const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

class ButlerDesigner extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.messages = [];
    this.mode = "edit";
    this.shadowRoot.addEventListener("submit", (event) => {
      event.preventDefault();
      this.send();
    });
    this.shadowRoot.addEventListener("change", ({target}) => {
      if (target.name === "mode") this.mode = target.value;
      else if (target.name === "agent") this.agent = target.value;
      else return;
      this.resetConversation();
      this.render();
    });
    this.shadowRoot.addEventListener("input", ({target}) => {
      if (target.name === "prompt") this.prompt = target.value;
    });
    this.shadowRoot.addEventListener("click", ({target}) => {
      if (target.dataset.action === "load") this.load();
      if (target.dataset.action === "import") this.importDashboard();
    });
  }

  connectedCallback() {
    const profile = this.editor._draft;
    const page = profile.screens.find((item) => item.screen_id === this.editor._activeScreenId) || profile.screens[0];
    const view = page.views?.find((item) => item.screen_id === this.editor._activeViewId);
    if (this.profileId !== profile.profile_id || this.pageId !== page.screen_id || this.viewId !== view?.screen_id) {
      this.resetConversation();
      this.mode = "edit";
    }
    this.profileId = profile.profile_id;
    this.pageId = page.screen_id;
    this.viewId = view?.screen_id;
    this.pageTitle = view ? `${page.title} / ${view.title}` : page.title;
    this.render();
    if (!this.agents && !this.loading && !this.error) this.load();
  }

  resetConversation() {
    this.messages = [];
    this.pendingImport = null;
    this.conversationId = null;
    this.error = "";
  }

  async load() {
    this.loading = true;
    this.error = "";
    this.render();
    try {
      const {agents} = await this.editor._hass.callWS({type: "biofects_butler/dashboard_design_agents"});
      this.agents = agents;
      this.agent = agents[0]?.entity_id;
    } catch (error) {
      this.error = error?.message || "Could not load design agents.";
    } finally {
      this.loading = false;
      this.render();
    }
  }

  async send() {
    const prompt = this.prompt?.trim();
    if (!prompt || !this.agent || this.busy) return;
    const editor = this.editor;
    const profile = JSON.stringify(editor._draft);
    const pageId = this.pageId;
    const activeViewId = editor._activeViewId;
    this.prompt = "";
    this.error = "";
    this.messages.push({role: "You", text: prompt});
    this.busy = true;
    this.render();
    try {
      const result = await editor._hass.callWS({
        type: "biofects_butler/design_dashboard", agent_id: this.agent,
        mode: this.mode, page_id: pageId, profile: JSON.parse(profile), prompt,
        ...(this.mode === "edit" && activeViewId ? {view_id: activeViewId} : {}),
        ...(this.conversationId ? {conversation_id: this.conversationId} : {}),
      });
      if (!this.isConnected || this.pageId !== pageId || editor._activeViewId !== activeViewId
          || JSON.stringify(editor._draft) !== profile) {
        this.error = "The editor changed while the agent was working. Send the request again to use the current draft.";
        this.prompt = prompt;
        return;
      }
      if (result.dashboard_import) {
        this.pendingImport = result.dashboard_import;
        this.messages.push({role: "Butler Design AI", text: result.message});
        return;
      }
      this.pendingImport = null;
      this.conversationId = result.conversation_id;
      this.messages.push({role: "Butler Design AI", text: result.message});
      if (result.profile) {
        const newPage = result.profile.screens.find(
          (page) => !editor._draft.screens.some((old) => old.screen_id === page.screen_id),
        );
        this.pageId = newPage?.screen_id || pageId;
        this.mode = "edit";
        this.viewId = result.view_id || undefined;
        editor._applyDesignDraft(result.profile, editor._draft, pageId, result.view_id);
      }
    } catch (error) {
      this.prompt = prompt;
      this.error = error?.message || "The design request failed.";
    } finally {
      this.busy = false;
      this.render();
      this.shadowRoot.querySelector("textarea")?.focus({preventScroll: true});
    }
  }

  async importDashboard() {
    if (!this.pendingImport || this.busy) return;
    const editor = this.editor;
    const profile = JSON.stringify(editor._draft);
    const savedDraft = editor._draftLibrary?.drafts?.find((item) => item.profile_id === editor._draft.profile_id);
    const alreadySaved = [editor._loadedProfile, savedDraft].some((item) => item && JSON.stringify(item) === profile);
    if (!alreadySaved && !window.confirm("Open the imported dashboard and discard unsaved changes to this Butler draft?")) return;
    this.busy = true;
    this.error = "";
    this.render();
    try {
      const imported = await editor._importLovelace(this.pendingImport.path, profile);
      if (!imported) this.error = editor._message;
    } finally {
      this.busy = false;
      this.render();
    }
  }

  render() {
    const option = (value, label, selected) =>
      `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`;
    const disabled = this.busy ? "disabled" : "";
    this.shadowRoot.innerHTML = `
      <style>
        :host{display:block;color:inherit;font:14px/1.45 system-ui,sans-serif}
        section{display:grid;gap:12px;padding:14px;border:1px solid var(--line);border-radius:10px;background:var(--panel)}
        h2,p{margin:0} h2{font-size:1rem} .status,.empty{color:var(--muted)}
        label,form{display:grid;gap:6px} select,textarea,button{font:inherit}
        select,textarea{box-sizing:border-box;width:100%;padding:8px;border:1px solid var(--line);border-radius:6px;background:#071014;color:inherit}
        .chat{display:grid;gap:8px;max-height:min(42vh,450px);overflow:auto}
        article{padding:9px;border:1px solid var(--line);border-radius:8px;overflow-wrap:anywhere}
        article p{white-space:pre-wrap} article.user{margin-inline-start:14px}
        textarea{resize:vertical}
        button{justify-self:start;padding:6px 14px;border:1px solid var(--line);border-radius:6px;color:var(--cyan);background:#071014;cursor:pointer}
        button:disabled{opacity:.55;cursor:default} [role=alert]{color:#ffb4ab}
      </style>
      <section>
        <h2>Butler Design AI</h2>
        ${this.agents?.length ? `
          <label>Work on<select name="mode" ${disabled}>${option("edit", `Edit ${this.pageTitle}`, this.mode)}${option("new", "Add a new page", this.mode)}</select></label>
          ${this.agents.length > 1 ? `<label>Design agent<select name="agent" ${disabled}>${this.agents.map((agent) => option(agent.entity_id, agent.name, this.agent)).join("")}</select></label>` : ""}
          <div class="chat" role="log" aria-label="Design conversation">${this.messages.length ? this.messages.map(({role, text}) =>
            `<article class="${role === "You" ? "user" : ""}"><strong>${role}</strong><p>${escapeHtml(text)}</p></article>`).join("")
            : '<p class="empty">Ask for a layout or changes to the current page draft.</p>'}</div>
          ${this.pendingImport ? `<button type="button" data-action="import" ${disabled}>Import ${escapeHtml(this.pendingImport.title)} as draft</button>` : ""}
          <form><label>Message<textarea name="prompt" rows="3" maxlength="4000" required ${disabled} placeholder="Move the forecast above the temperature cards.">${escapeHtml(this.prompt)}</textarea></label>
            <button type="submit" ${disabled}>Send</button>
          </form>` : this.loading ? "" : `<p>Configure a conversation agent with Butler Dashboard Design as its only tool set.</p><button data-action="load">Reload agents</button>`}
        <p class="status" role="status">${this.busy ? "Designing…" : this.loading ? "Loading design agent…" : ""}</p>
        ${this.error ? `<p role="alert">${escapeHtml(this.error)}</p>` : ""}
      </section>`;
    const log = this.shadowRoot.querySelector(".chat");
    if (log) log.scrollTop = log.scrollHeight;
  }
}

if (!customElements.get("biofects-butler-designer")) {
  customElements.define("biofects-butler-designer", ButlerDesigner);
}
