import { API, PANEL_HEADERS, curPage, h, pages } from '../main.js';
import { W } from '../registry.js';

// Live mirror of a desktop application window (e.g. Spotify) captured by the agent.
W['window-mirror'] = {
  needs: ['tick'],
  create(box, { o, page }) {
    const app = (o.app || 'spotify').trim();
    const fit = o.fit === 'cover' ? 'cover' : 'contain';
    const intervalMs = Math.max(200, Math.min(2000, Number(o.intervalMs) || 350));

    const img = h('img', 'wm-img');
    img.alt = '';
    img.style.objectFit = fit;
    const msg = h('div', 'wm-msg', `Waiting for ${app} window…`);
    box.classList.add('w-window-mirror');
    box.append(img, msg);

    let alive = true;
    let timer = 0;
    let inFlight = null;
    let blobUrl = null;

    const visible = () => alive && box.isConnected && !document.hidden
      && !document.body.classList.contains('night')
      && pages[curPage] === page && !box.closest('.stack-item:not(.active)');

    const schedule = (ms = intervalMs) => {
      clearTimeout(timer);
      timer = 0;
      if (!visible()) return;
      timer = setTimeout(pull, ms);
    };

    const pull = async () => {
      if (!visible() || inFlight) return;
      const ctl = new AbortController();
      inFlight = ctl;
      try {
        const res = await fetch(`${API}/window-mirror?app=${encodeURIComponent(app)}&t=${Date.now()}`, {
          cache: 'no-store',
          headers: PANEL_HEADERS,
          signal: ctl.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        const nextUrl = URL.createObjectURL(await res.blob());
        if (!alive || !visible()) { URL.revokeObjectURL(nextUrl); return; }
        img.src = nextUrl;
        if (blobUrl) URL.revokeObjectURL(blobUrl);
        blobUrl = nextUrl;
        img.classList.add('on');
        msg.hidden = true;
        schedule(intervalMs);
      } catch (_) {
        if (!alive || ctl.signal.aborted) return;
        img.classList.remove('on');
        msg.hidden = false;
        schedule(Math.max(intervalMs, 1200));
      } finally {
        if (inFlight === ctl) inFlight = null;
      }
    };

    pull();

    return {
      update() {
        if (visible() && !inFlight && !timer) pull();
        else if (!visible()) { clearTimeout(timer); timer = 0; }
      },
      destroy() {
        alive = false;
        clearTimeout(timer);
        if (inFlight) inFlight.abort();
        if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
      },
    };
  },
};
