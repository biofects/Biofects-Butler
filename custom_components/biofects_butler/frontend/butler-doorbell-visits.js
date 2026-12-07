class ButlerDoorbellVisits extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.visits = [];
    this.shadowRoot.innerHTML = `
      <style>
        :host { display:block; margin:12px 0; }
        .board { display:grid; grid-template-columns:minmax(8rem, 1fr) minmax(0, 2.5fr); gap:12px; }
        aside, main { border:1px solid var(--divider-color, #355362); border-radius:8px; padding:12px; min-width:0; }
        h3 { margin:0 0 12px; font-size:1rem; }
        .visits { display:grid; gap:6px; max-height:22rem; overflow:auto; }
        button { text-align:left; border:1px solid var(--divider-color, #355362); border-radius:6px; background:transparent; color:inherit; cursor:pointer; padding:8px; font:inherit; }
        button[aria-pressed="true"] { border-color:var(--primary-color, #4cc5d9); }
        button span { display:block; margin-top:3px; color:var(--secondary-text-color, #a4b7c2); font-size:.8rem; }
        video { display:block; width:100%; max-height:24rem; object-fit:contain; background:#000; }
        p { margin:8px 0 0; overflow-wrap:anywhere; }
      </style>
      <section class="board">
        <aside><h3>Recent visits</h3><div class="visits" aria-label="Doorbell visits"></div></aside>
        <main><h3>Doorbell recording</h3><video controls playsinline hidden></video><p role="status">Select a visit to play its recording.</p><p class="caption" hidden></p></main>
      </section>`;
    this.list = this.shadowRoot.querySelector(".visits");
    this.video = this.shadowRoot.querySelector("video");
    this.status = this.shadowRoot.querySelector("[role=status]");
    this.caption = this.shadowRoot.querySelector(".caption");
    this.video.addEventListener("error", () => {
      this.status.hidden = false;
      this.status.textContent = "This browser could not play the recording.";
    });
  }

  set hass(value) {
    this._hass = value;
    if (this.isConnected && !this.timer) this.start();
  }

  connectedCallback() {
    if (this._hass) this.start();
  }

  disconnectedCallback() {
    clearInterval(this.timer);
    this.timer = null;
    this.clearVideo();
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.refresh(), 15000);
    this.refresh();
  }

  async refresh() {
    try {
      const { visits } = await this._hass.callApi("GET", "biofects_butler/doorbell_visits");
      if (!this.isConnected) return;
      this.visits = visits;
      this.renderList();
    } catch {
      if (this.isConnected && !this.visits.length) this.list.textContent = "Recent visits are unavailable.";
    }
  }

  renderList() {
    if (!this.visits.length) {
      this.list.textContent = "No recorded visits yet.";
      return;
    }
    const focusedId = this.shadowRoot.activeElement?.dataset.visit;
    this.list.replaceChildren(...this.visits.map((visit) => {
      const button = document.createElement("button");
      const date = document.createElement("span");
      button.type = "button";
      button.dataset.visit = visit.id;
      button.textContent = visit.camera.replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase());
      button.setAttribute("aria-pressed", String(this.selected === visit.id));
      date.textContent = new Date(visit.start).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
      button.append(date);
      button.addEventListener("click", () => this.play(visit));
      return button;
    }));
    if (focusedId) [...this.list.children].find((item) => item.dataset.visit === focusedId)?.focus();
  }

  clearVideo() {
    this.download?.abort();
    this.video.pause();
    this.video.removeAttribute("src");
    if (this.videoUrl) URL.revokeObjectURL(this.videoUrl);
    this.videoUrl = null;
    this.video.hidden = true;
  }

  async play(visit) {
    this.clearVideo();
    this.selected = visit.id;
    this.renderList();
    this.caption.textContent = visit.caption || "No caption available.";
    this.caption.hidden = false;
    this.status.hidden = false;
    this.status.textContent = "Loading recording…";
    const download = new AbortController();
    this.download = download;
    try {
      const result = await fetch(`/api/biofects_butler/doorbell_visits/${encodeURIComponent(visit.id)}/video`, {
        headers: { Authorization: `Bearer ${this._hass.auth.data.access_token}` },
        signal: download.signal,
      });
      if (!result.ok) throw new Error("Recording unavailable");
      const video = await result.blob();
      if (download.signal.aborted || !this.isConnected) return;
      this.videoUrl = URL.createObjectURL(video);
      this.video.src = this.videoUrl;
      this.video.hidden = false;
      this.status.hidden = true;
      this.video.play().catch(() => {});
    } catch {
      if (!download.signal.aborted) this.status.textContent = "Recording unavailable.";
    }
  }

  setConfig() {}

  getCardSize() { return 4; }
}

if (!customElements.get("butler-doorbell-visits")) {
  customElements.define("butler-doorbell-visits", ButlerDoorbellVisits);
}
