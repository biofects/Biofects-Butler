const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

class ButlerDesigner extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.messages = [];
    this.shadowRoot.addEventListener("submit", (event) => {
      event.preventDefault();
      this.send();
    });
    this.shadowRoot.addEventListener("change", ({target}) => {
      if (target.name === "profile") this.selectProfile(target.value);
      else if (target.name === "page" || target.name === "agent") {
        this[target.name] = target.value;
        this.resetChat();
      }
      this.render();
    });
    this.shadowRoot.addEventListener("input", ({target}) => {
      if (target.name === "prompt") this.prompt = target.value;
    });
    this.shadowRoot.addEventListener("click", ({target}) => {
      if (target.dataset.action === "load") this.load();
      if (target.dataset.action === "save") this.save();
      if (target.dataset.action === "discard") {
        this.working = this.savedDraft || this.published;
        this.page = this.working.screens.some((page) => page.screen_id === this.page) ? this.page : "";
        this.pending = false;
        this.resetChat();
        this.render();
      }
      if (target.dataset.action === "menu") {
        this.dispatchEvent(new Event("hass-toggle-menu", {bubbles: true, composed: true}));
      }
    });
  }

  set hass(value) {
    const first = !this._hass;
    this._hass = value;
    if (first && this.isConnected) this.load();
  }

  connectedCallback() {
    this.render();
    if (this._hass && !this.profiles) this.load();
  }

  call(command, fields = {}) {
    return this._hass.callWS({type: `biofects_butler/${command}`, ...fields});
  }

  async load() {
    if (this.busy) return;
    this.busy = "Loading dashboards…";
    this.render();
    try {
      const [snapshot, library, options] = await Promise.all([
        this.call("get_dashboard_profiles"), this.call("get_profile_drafts"), this.call("dashboard_design_agents"),
      ]);
      this.profiles = snapshot.profiles;
      this.drafts = library.drafts;
      this.agents = options.agents;
      this.agent = this.agents.find((agent) => agent.entity_id === this.agent)?.entity_id || this.agents[0]?.entity_id;
      this.selectProfile(this.profiles.find((item) => item.profile_id === this.profileId)?.profile_id || this.profiles[0]?.profile_id);
    } catch (error) {
      this.error = error?.message || "Could not load dashboards.";
    } finally {
      this.busy = "";
      this.render();
    }
  }

  selectProfile(id) {
    this.profileId = id;
    this.published = this.profiles.find((item) => item.profile_id === id);
    this.savedDraft = this.drafts.find((item) => item.profile_id === id) || null;
    this.working = this.savedDraft || this.published;
    this.page = "";
    this.pending = false;
    this.review = "";
    this.resetChat();
  }

  resetChat() {
    this.messages = [];
    this.conversationId = null;
    this.error = "";
  }

  async send() {
    const prompt = this.prompt?.trim();
    if (!prompt || !this.working || !this.agent || this.busy) return;
    this.prompt = "";
    this.error = "";
    this.messages.push({role: "You", text: prompt});
    this.busy = "Designing…";
    this.render();
    try {
      const result = await this.call("design_dashboard", {
        agent_id: this.agent, mode: this.page ? "edit" : "new", page_id: this.page,
        profile: this.working, prompt, ...(this.conversationId ? {conversation_id: this.conversationId} : {}),
      });
      this.conversationId = result.conversation_id;
      this.messages.push({role: "Butler Design AI", text: result.message});
      if (result.profile) {
        if (!this.page) this.page = result.profile.screens.find(
          (page) => !this.working.screens.some((old) => old.screen_id === page.screen_id),
        )?.screen_id || "";
        this.working = result.profile;
        this.pending = true;
        this.review = "";
      }
    } catch (error) {
      this.prompt = prompt;
      this.error = error?.message || "The design request failed.";
    } finally {
      this.busy = "";
      this.render();
    }
  }

  async save() {
    if (!this.pending || this.busy) return;
    this.busy = "Saving draft…";
    this.error = "";
    this.render();
    try {
      const {profile} = await this.call("save_profile_draft", {
        profile: this.working, expected_draft: this.savedDraft, expected_published: this.published,
      });
      this.savedDraft = profile;
      this.drafts = [...this.drafts.filter((item) => item.profile_id !== profile.profile_id), profile];
      this.pending = false;
      this.review = "/biofects-butler?" + new URLSearchParams({draft: this.profileId, page: this.page});
    } catch (error) {
      this.error = error?.message || "Could not save the draft.";
    } finally {
      this.busy = "";
      this.render();
    }
  }

  render() {
    const option = (value, label, selected) =>
      `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`;
    const disabled = this.busy ? "disabled" : "";
    this.shadowRoot.innerHTML = `
      <style>
        :host{display:block;color:var(--primary-text-color);background:var(--primary-background-color);min-height:100%}
        main{max-width:840px;margin:auto;padding:24px 20px 40px}
        h1{font-size:1.7rem;margin:0 0 8px} p{margin:0;line-height:1.55}
        .intro,.status{color:var(--secondary-text-color)}
        .scope{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;margin:24px 0}
        label{display:grid;gap:6px} select,textarea,button,a{font:inherit}
        select,textarea{box-sizing:border-box;width:100%;padding:10px;border:1px solid var(--divider-color);border-radius:8px;background:var(--card-background-color);color:inherit}
        .chat{display:grid;gap:14px;margin:14px 0;max-height:55vh;overflow:auto}
        article{padding:12px 16px;border:1px solid var(--divider-color);background:var(--card-background-color);border-radius:12px;overflow-wrap:anywhere}
        article p{white-space:pre-wrap} article.user{margin-inline-start:24px}
        form{display:grid;gap:12px} textarea{resize:vertical}
        .actions{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:12px 0}
        button,a{padding:8px 14px;border-radius:8px;border:1px solid var(--divider-color);color:inherit;background:var(--card-background-color);cursor:pointer}
        .primary{background:var(--primary-color);color:var(--text-primary-color);border-color:transparent}
        button:disabled{opacity:.55;cursor:default} [role=alert]{color:var(--error-color)}
      </style>
      <main>
        <h1><button type="button" data-action="menu" aria-label="Toggle Home Assistant sidebar">☰</button> Butler Design AI</h1>
        <p class="intro">Create and edit Butler dashboard pages. Save a draft to review it in Butler Dashboards.</p>
        ${this.working && this.agents?.length ? `
          <div class="scope">
            <label>Dashboard<select name="profile" ${this.pending ? "disabled" : disabled}>${this.profiles.map((p) => option(p.profile_id, p.name, this.profileId)).join("")}</select></label>
            <label>Page<select name="page" ${disabled}>${option("", "Add a new page", this.page)}${this.working.screens.map((p) => option(p.screen_id, p.title, this.page)).join("")}</select></label>
            ${this.agents.length > 1 ? `<label>Design agent<select name="agent" ${disabled}>${this.agents.map((a) => option(a.entity_id, a.name, this.agent)).join("")}</select></label>` : ""}
          </div>
          <div class="chat" role="log" aria-label="Design conversation">${this.messages.map(({role,text}) =>
            `<article class="${role === "You" ? "user" : ""}"><strong>${role}</strong><p>${escapeHtml(text)}</p></article>`).join("")}</div>
          <form><label>Message<textarea name="prompt" rows="3" maxlength="4000" required ${disabled} placeholder="Add a weather page with my forecast and outdoor temperature.">${escapeHtml(this.prompt)}</textarea></label>
            <div class="actions"><button class="primary" type="submit" ${disabled}>Send</button>
            ${this.pending ? `<button type="button" data-action="save" ${disabled}>Save draft</button><button type="button" data-action="discard" ${disabled}>Discard changes</button>` : ""}
            ${this.review ? `<a href="${escapeHtml(this.review)}">Review in Butler Dashboards</a>` : ""}</div>
          </form>` : this.busy ? "" : `<p>${this.agents?.length ? "No Butler dashboards are available." : "Configure a conversation agent with Butler Dashboard Design as its only tool set."}</p><button data-action="load">Reload</button>`}
        <p class="status" role="status">${escapeHtml(this.busy || (this.pending ? "Draft changes ready to save." : this.review ? "Draft saved." : ""))}</p>
        ${this.error ? `<p role="alert">${escapeHtml(this.error)}</p>` : ""}
      </main>`;
    const log = this.shadowRoot.querySelector(".chat");
    if (log) log.scrollTop = log.scrollHeight;
  }
}

if (!customElements.get("biofects-butler-designer")) {
  customElements.define("biofects-butler-designer", ButlerDesigner);
}
