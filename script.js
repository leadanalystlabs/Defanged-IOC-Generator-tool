(function(){
  const root = document.documentElement;
  const themeIcon = document.getElementById('themeIcon');
  const themeToggle = document.getElementById('themeToggle');
  const STORAGE_KEY = 'lal-ioc-theme';

  function applyTheme(theme){
    if (theme === 'light'){
      root.setAttribute('data-theme', 'light');
      if (themeIcon) themeIcon.textContent = '☾';
    } else {
      root.removeAttribute('data-theme');
      if (themeIcon) themeIcon.textContent = '☀';
    }
  }

  function getStoredTheme(){
    try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
  }

  function storeTheme(theme){
    try { localStorage.setItem(STORAGE_KEY, theme); } catch (e) { /* ignore */ }
  }

  const stored = getStoredTheme();
  if (stored){
    applyTheme(stored);
  } else {
    applyTheme('dark'); // site default
  }

  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      const isLight = root.getAttribute('data-theme') === 'light';
      const next = isLight ? 'dark' : 'light';
      applyTheme(next);
      storeTheme(next);
    });
  }

  /* ---------- IOC extraction ---------- */
  const iocPatterns = [
    { type: 'url',    re: /\bhttps?:\/\/[^\s"'<>]+/g },
    { type: 'email',  re: /\b[a-zA-Z0-9._%+-]+@(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}\b/g },
    { type: 'ipv4',   re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g },
    { type: 'hash',   re: /\b[a-fA-F0-9]{64}\b|\b[a-fA-F0-9]{40}\b|\b[a-fA-F0-9]{32}\b/g },
    { type: 'domain', re: /\b(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}\b/g }
  ];

  let mode = 'defang'; // 'defang' | 'refang'

  function defangString(str){
    return str
      .replace(/\./g, '[.]')
      .replace(/@/g, '[@]')
      .replace(/:/g, '[:]');
  }

  // Normalizes common defang styles back to live form.
  function refangText(str){
    const OPEN = '[\\[\\(\\{]', CLOSE = '[\\]\\)\\}]';
    return str
      // hxxp(s) / fxp(s) -> http(s) / ftp(s), only when followed by a separator
      .replace(/\bhxxp(s?)(?=[:\[\(\{])/gi, 'http$1')
      .replace(/\bfxp(s?)(?=[:\[\(\{])/gi, 'ftp$1')
      // [://]
      .replace(/[\[\(\{]\s*:\/\/\s*[\]\)\}]/g, '://')
      // [:] (:) {:}
      .replace(new RegExp(`${OPEN}\\s*:\\s*${CLOSE}`, 'g'), ':')
      // [.] (.) {.} [dot] (dot) {dot}
      .replace(new RegExp(`${OPEN}\\s*(?:\\.|dot)\\s*${CLOSE}`, 'gi'), '.')
      // [@] (@) {@} [at] (at) {at}
      .replace(new RegExp(`${OPEN}\\s*(?:@|at)\\s*${CLOSE}`, 'gi'), '@');
  }

  // Each result: { type, input, output }
  //   defang mode: input = live IOC,         output = defanged
  //   refang mode: input = defanged (clean), output = live IOC
  function extractIOCs(text){
    const results = [];
    const claimedRanges = [];
    const source = mode === 'refang' ? refangText(text) : text;

    function overlaps(start, end){
      return claimedRanges.some(r => start < r.end && end > r.start);
    }

    for (const { type, re } of iocPatterns){
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(source)) !== null){
        const start = match.index;
        const end = start + match[0].length;
        if (re.lastIndex === match.index) re.lastIndex++;
        if (overlaps(start, end)) continue;
        claimedRanges.push({ start, end });

        const live = match[0];
        const fanged = type === 'hash' ? live : defangString(live);

        results.push(mode === 'refang'
          ? { type, input: fanged, output: live }
          : { type, input: live,   output: fanged });
      }
    }
    return results;
  }

  function escapeHtml(str){
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function renderIOCs(iocs){
    const tbody = document.getElementById('iocTableBody');
    const countLabel = document.getElementById('countLabel');

    if (iocs.length === 0){
      tbody.innerHTML = '<tr><td colspan="4" class="empty">// no IOCs found _</td></tr>';
      countLabel.textContent = '';
      return;
    }

    countLabel.textContent = `${iocs.length} IOC${iocs.length === 1 ? '' : 's'} found`;

    // Always escaped text, never links, so refanged IOCs can't be clicked by accident.
    tbody.innerHTML = iocs.map((ioc, i) => `
      <tr>
        <td><span class="badge">${escapeHtml(ioc.type)}</span></td>
        <td class="mono">${escapeHtml(ioc.input)}</td>
        <td class="mono">${escapeHtml(ioc.output)}</td>
        <td><button class="copy-btn" data-idx="${i}">Copy</button></td>
      </tr>
    `).join('');

    tbody.querySelectorAll('.copy-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        copyText(iocs[parseInt(btn.dataset.idx, 10)].output);
      });
    });
  }

  function copyText(text){
    const done = () => showToast('Copied!');
    const fail = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast('Copied!');
      } catch (e) {
        showToast('Copy failed');
      }
    };

    if (navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(text).then(done).catch(fail);
    } else {
      fail();
    }
  }

  let toastTimer = null;

  function showToast(msg){
    const toast = document.getElementById('toast');
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 1400);
  }

  let currentIOCs = [];

  function run(){
    const raw = document.getElementById('inputText').value.trim();
    if (!raw){
      showToast('Paste some text first');
      return;
    }
    const sanitized = (window.DOMPurify ? DOMPurify.sanitize(raw, { ALLOWED_TAGS: [] }) : raw);
    currentIOCs = extractIOCs(sanitized);
    renderIOCs(currentIOCs);
  }

  function setMode(next){
    mode = next;
    const isRefang = mode === 'refang';

    const dBtn = document.getElementById('modeDefang');
    const rBtn = document.getElementById('modeRefang');
    if (dBtn) { dBtn.classList.toggle('active', !isRefang); dBtn.setAttribute('aria-pressed', String(!isRefang)); }
    if (rBtn) { rBtn.classList.toggle('active', isRefang);  rBtn.setAttribute('aria-pressed', String(isRefang)); }

    const c1 = document.getElementById('colInput');
    const c2 = document.getElementById('colOutput');
    if (c1) c1.textContent = isRefang ? 'Defanged' : 'Original';
    if (c2) c2.textContent = isRefang ? 'Refanged' : 'Defanged';

    const input = document.getElementById('inputText');
    if (input && !input.value.trim()) {
      input.placeholder = isRefang
        ? 'Paste defanged text (hxxp://evil[.]com, 1[.]2[.]3[.]4, user[@]evil[.]com)...'
        : 'Paste text containing IOCs...';
    }

    if (currentIOCs.length) run(); // re-process existing input in the new mode
  }

  const dBtn = document.getElementById('modeDefang');
  const rBtn = document.getElementById('modeRefang');
  if (dBtn) dBtn.addEventListener('click', () => setMode('defang'));
  if (rBtn) rBtn.addEventListener('click', () => setMode('refang'));

  document.getElementById('generateBtn').addEventListener('click', run);

  document.getElementById('clearBtn').addEventListener('click', () => {
    document.getElementById('inputText').value = '';
    currentIOCs = [];
    renderIOCs([]);
  });

  document.getElementById('copyAllBtn').addEventListener('click', () => {
    if (currentIOCs.length === 0){
      showToast('Nothing to copy');
      return;
    }
    const text = currentIOCs.map(i => `${i.type}: ${i.output}`).join('\n');
    copyText(text);
  });
})();
