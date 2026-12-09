// Same placement rules as Android DashboardGrid: pinned panels reserve cells before automatic ones.
function transferCanvasBinding(editor, from, to, bindingIndex, before = null, copy = false) {
  const binding = from?.bindings?.[bindingIndex];
  if (!binding || !to) return false;
  const linked = (from.actions || []).filter((action) => action.source_id === binding.target_id || (!action.source_id && action.target_id === binding.target_id && ["more_info","toggle","activate"].includes(action.type)));
  to.bindings ||= [];
  if ((copy || from !== to) && (to.bindings.some((candidate) => candidate.target_id === binding.target_id) || to.bindings.length >= 100 || (to.actions || []).length + linked.length > 20)) {
    editor._message = "The destination panel already has this card or is full.";
    return false;
  }
  if (!copy) from.bindings.splice(bindingIndex, 1);
  let index = before === null ? to.bindings.length : before;
  if (from === to && before !== null && bindingIndex < before) index--;
  to.bindings.splice(Math.max(0, index), 0, copy ? clone(binding) : binding);
  if (from !== to) {
    if (!copy) from.actions = (from.actions || []).filter((action) => !linked.includes(action));
    to.actions = [...(to.actions || []), ...(copy ? clone(linked) : linked)];
  }
  editor._canvasCard = {sectionId: to.section_id, entityId: binding.target_id};
  editor._activeSectionSlot = to.slot;
  editor._message = "";
  return true;
}

function responsiveGrid(screen, viewport, columns) {
  if (viewport === "desktop" || !screen.sections.some((section) => section.responsive?.[viewport])) return screen;
  const configured = Number(screen.grid_columns || 4);
  return {...screen, grid_columns: columns, sections: screen.sections.map((section) => ({
    ...section, grid_column: 0, grid_row: 0,
    column_span: Math.ceil(Number(section.column_span || 2) * columns / configured),
    ...section.responsive?.[viewport],
  }))};
}

function dashboardGridPlacements(screen, columns = Number(screen.grid_columns || 4)) {
  const configured = Number(screen.grid_columns || 4);
  const responsive = columns !== configured;
  const occupied = new Set();
  const placements = [];
  const order = screen.sections.map((section, index) => ({section, index})).sort((a, b) =>
    Number(!responsive && (b.section.grid_column > 0 || b.section.grid_row > 0)) - Number(!responsive && (a.section.grid_column > 0 || a.section.grid_row > 0)));
  for (const {section, index} of order) {
    const width = Math.min(columns, Math.max(1, Math.ceil(Number(section.column_span || 2) * columns / configured)));
    const height = Math.min(8, Math.max(1, Number(section.row_span || 1)));
    const pinnedColumn = !responsive && section.grid_column > 0 ? Math.min(Number(section.grid_column) - 1, columns - width) : null;
    let row = responsive ? 0 : Math.max(0, Number(section.grid_row || 0) - 1);
    let column;
    while (column === undefined) {
      const candidates = pinnedColumn === null ? Array.from({length: columns - width + 1}, (_, x) => x) : [pinnedColumn];
      column = candidates.find((x) => {
        for (let y = row; y < row + height; y++) for (let col = x; col < x + width; col++) if (occupied.has(`${col},${y}`)) return false;
        return true;
      });
      if (column === undefined) row++;
    }
    for (let y = row; y < row + height; y++) for (let col = column; col < column + width; col++) occupied.add(`${col},${y}`);
    placements[index] = {column, row, width, height};
  }
  return placements;
}

const SIMPSONS_CHARACTERS = {simpsons_homer:"Homer", simpsons_marge:"Marge", simpsons_bart:"Bart", simpsons_lisa:"Lisa", simpsons_maggie:"Maggie"};
const SIMPSONS_BACKGROUNDS = {plain:"Blue background", house:"Simpsons’ house", kwik_e_mart:"Kwik-E-Mart"};
const BENDER_BACKGROUNDS = {plain:"Plain teal", planet_express:"Planet Express", new_new_york:"New New York at night", robot_bar:"Robot bar"};
const PICKLE_RICK_BACKGROUNDS = {plain:"Plain green", garage:"Rick’s garage", portal_world:"Portal world", sewer_lab:"Sewer lab"};
const DISPLAY_THEMES = ["santa_claus", "santa_claus__plain", "pickle_rick", ...Object.keys(PICKLE_RICK_BACKGROUNDS).filter(key => key !== "plain").map(key => `pickle_rick__${key}`), "futurama_bender", ...Object.keys(BENDER_BACKGROUNDS).filter(key => key !== "plain").map(key => `futurama_bender__${key}`), "hal_9000", "butler_neon", "holographic_interface", "companion", "butler", ...Object.keys(SIMPSONS_CHARACTERS), ...Object.keys(SIMPSONS_CHARACTERS).flatMap(character => ["house", "kwik_e_mart"].map(background => `${character}__${background}`))];

const COMPOSITIONS = {
  radial_command_overview: ["overview", "left_menu", "reactor", "right_menu", "media", "events"],
  security_camera_board: ["status", "camera_primary", "camera_grid", "controls", "events"],
  focused_control: ["left_instrument", "core", "right_instrument", "footer"],
  full_page: ["full_page"],
  freeform_grid: [],
};

const LAYOUTS = {
  radial_command_overview: { name: "Command Center", description: "Overview, menus, assistant, media and events" },
  security_camera_board: { name: "Camera & Security", description: "Status, cameras, controls and events" },
  focused_control: { name: "Room Controls", description: "Large central controls with supporting panels" },
  full_page: { name: "Full Page", description: "One panel fills the entire dashboard body" },
  freeform_grid: { name: "Visual designer", description: "Drag panels and entities, resize, and change card behavior" },
};

const SLOT_LABELS = {
  overview: "Overview", left_menu: "Left Commands", reactor: "Assistant", right_menu: "Right Commands", media: "Media", events: "Upcoming Events",
  status: "Security Overview", camera_primary: "Featured Camera", camera_grid: "Camera Strip", controls: "Controls", events: "Recent Events",
  left_instrument: "Left Panel", core: "Main Control", right_instrument: "Right Panel", footer: "Lower Panel",
  full_page: "Full Page Panel",
};

const SECTION_TYPES = [
  "status_overview", "orbital_menu", "entity_controls", "security", "climate",
  "cameras", "doorbell_visits", "list_detail", "media", "events", "weather", "power", "quick_commands", "form", "calendar_form", "recipe_browser", "assistant", "heading", "text", "image",
];
const ACTION_TYPES = ["more_info", "toggle", "activate", "navigate", "call_service"];
const BINDING_ROLES = [
  "none", "calendar_source", "weather_source", "media_source", "event_title",
  "event_notification", "event_all_day", "event_all_day_date", "event_start",
  "event_end", "event_description", "event_repeat", "event_create", "event_reset",
  "recipe_results", "recipe_search", "recipe_selected", "recipe_detail",
];

const clone = (value) => JSON.parse(JSON.stringify(value));

function editingLayout(editor, index) {
  const page = editor._draft.screens[index];
  if (page?.screen_id !== editor._activeScreenId) return page;
  return page.views?.find((view) => view.screen_id === editor._activeViewId) || page;
}
const escapeHtml = (value) => String(value ?? "").replace(
  /[&<>'"]/g,
  (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character],
);
const label = (value) => String(value).replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const slug = (value) => String(value).toLowerCase().trim().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");

class BiofectsButlerPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._snapshot = null;
    this._draft = null;
    this._selectedId = null;
    this._message = "";
    this._loading = false;
    this._saving = false;
    this._activeScreenId = null;
    this._activeViewId = null;
    this._activeWorkspace = "dashboard";
    this._activeSectionSlot = null;
    this._editorDialog = null;
    this._iconBrowser = null;
    this._mdiIcons = [];
    this._setupOptions = null;
    this._lovelaceDashboardPath = null;
    this._lovelaceSource = null;
    this._lovelaceViewIndex = 0;
    this._lovelaceImportMode = "add";
  }

  set hass(value) {
    const firstConnection = !this._hass;
    this._hass = value;
    const visitBoard = this.shadowRoot.querySelector("butler-doorbell-visits");
    if (visitBoard && customElements.get("butler-doorbell-visits")) visitBoard.hass = value;
    if (firstConnection && this.isConnected) this._load();
    this._updateSelectors();
  }

  set panel(value) {
    this._panel = value;
  }

  connectedCallback() {
    this.shadowRoot.addEventListener("click", (event) => this._onClick(event));
    this.shadowRoot.addEventListener("change", (event) => this._onChange(event));
    this.shadowRoot.addEventListener("input", (event) => this._onInput(event));
    this.shadowRoot.addEventListener("pointerdown", (event) => this._onCanvasResize(event));
    this.shadowRoot.addEventListener("dragstart", (event) => this._onDragStart(event));
    this.shadowRoot.addEventListener("dragover", (event) => this._onDragOver(event));
    this.shadowRoot.addEventListener("drop", (event) => this._onDrop(event));
    this._render();
    if (this._hass) this._load();
  }

  async _load(preferredId = this._selectedId) {
    if (this._loading) return;
    this._loading = true;
    this._message = "Loading profiles...";
    this._render();
    try {
      [this._snapshot, this._setupOptions, this._draftLibrary] = await Promise.all([
        this._hass.callWS({ type: "biofects_butler/get_dashboard_profiles" }),
        this._hass.callWS({ type: "biofects_butler/get_setup_options" }),
        this._hass.callWS({ type: "biofects_butler/get_profile_drafts" }).catch(() => ({})),
      ]);
      const profiles = this._snapshot.profiles || [];
      const selected = profiles.find((profile) => profile.profile_id === preferredId) || profiles[0];
      this._selectedId = selected?.profile_id || null;
      this._draft = selected ? clone(selected) : null;
      this._draft?.screens.forEach((screen) => this._ensureScreenSections(screen));
      this._loadedProfile = selected ? clone(selected) : null;
      await this._loadMdiIcons();
      if (!this._draft?.screens.some((screen) => screen.screen_id === this._activeScreenId)) {
        this._activeScreenId = this._draft?.default_screen_id || this._draft?.screens[0]?.screen_id || null;
      }
      this._message = "";
    } catch (error) {
      this._message = error?.message || "Unable to load Butler profiles.";
    } finally {
      this._loading = false;
      this._render();
    }
  }

  _render() {
    if (!this.shadowRoot) return;
    const profiles = this._snapshot?.profiles || [];
    const displays = this._snapshot?.displays || [];
    const dashboards = Object.entries(this._hass?.panels || {})
      .filter(([, panel]) => panel.component_name === "lovelace")
      .map(([path, panel]) => ({ path, title: panel.title || panel.config?.title || label(path) }));
    const profileButtons = profiles.map((profile) =>
      `<button class="profile-choice ${profile.profile_id === this._selectedId ? "selected" : ""}" data-action="select-profile-button" data-profile-id="${escapeHtml(profile.profile_id)}"><ha-icon icon="${profile.profile_id === this._selectedId ? "mdi:radiobox-marked" : "mdi:radiobox-blank"}"></ha-icon><span>${escapeHtml(profile.name)}</span></button>`,
    ).join("");

    this.shadowRoot.innerHTML = `
      <style>${this._styles()}
      .display-editor-context{display:flex;gap:20px;align-items:center;border:1px solid var(--line);padding:14px;margin-bottom:16px;background:#0a1d29}.display-editor-context>label{min-width:230px;margin:0}.display-editor-context>div{display:flex;flex-direction:column;gap:7px}.display-editor-context small{line-height:1.5}.shared-profile-note{color:#e6c986}.preview-content-list{display:flex;flex-direction:column;gap:7px;width:100%;overflow:hidden}.preview-content-card{display:flex;align-items:center;gap:6px;padding:8px;border:1px solid #48778b;border-radius:10px;background:#192e40}.preview-content-card>span{display:flex;flex-direction:column;gap:4px;min-width:0}.preview-content-card b{font-size:10px;font-weight:600}.preview-content-card small{font-size:9px}.preview-content-card ha-icon,.preview-command ha-icon{--mdc-icon-size:18px;flex-shrink:0}.preview-command{display:flex;align-items:center;gap:7px;padding:9px;border:1px solid #6e9cad;border-radius:12px}.preview-panel-title{font-size:11px;font-weight:600;align-self:start}.preview-robot-art{height:80%;width:100%;max-height:290px}.preview-reactor-art{font-size:65px!important;color:#78edff;align-self:center}.layout-preview .preview-stage.arrangement-companion{height:auto;min-height:340px;aspect-ratio:16/10;background:linear-gradient(120deg,#111e30,#263f53,#171a31)}.arrangement-companion .preview-slot{justify-content:start;border-radius:14px;gap:10px;overflow:hidden;background:#172638;padding:10px}.arrangement-companion .slot-reactor{border-color:transparent;background:transparent;align-items:center}.arrangement-companion .preview-navigation{grid-area:navigation;display:flex;gap:10px;align-items:center;overflow:hidden;border-top:1px solid #48778b;font-size:8px}.preview-caption{display:block;margin-top:10px;line-height:1.5}@container(max-width:700px){.display-editor-context{flex-direction:column;align-items:stretch}.display-editor-context>label{min-width:0}.preview-content-card{padding:4px}.preview-content-card b{font-size:8px}}

      .preview-stage.radial_command_overview.arrangement-companion{grid-template-columns:32fr 32fr 36fr;grid-template-rows:1fr 1fr 32px;grid-template-areas:"overview media reactor" "overview events reactor" "navigation navigation navigation"}
      .preview-stage.radial_command_overview.arrangement-console{grid-template-columns:25fr 43fr 32fr;grid-template-rows:1fr 1fr 32px;grid-template-areas:"reactor overview media" "reactor overview events" "left_menu left_menu right_menu"}
      .preview-stage.radial_command_overview.arrangement-observatory{grid-template-columns:62fr 38fr;grid-template-rows:2fr 1fr 1fr 32px;grid-template-areas:"reactor overview" "reactor media" "reactor events" "left_menu right_menu"}
      .preview-stage.radial_command_overview.arrangement-wings{grid-template-columns:23fr 50fr 27fr;grid-template-rows:1fr 1fr 32px;grid-template-areas:"overview reactor media" "overview reactor events" "left_menu left_menu right_menu"}
</style>
      <main>
        <header class="page-header">
          <div>
            <p class="eyebrow">BIOFECTS BUTLER / CONFIGURATION</p>
            <h1>Butler Configuration</h1>
          </div>
        </header>
        ${this._message ? `<div class="notice">${escapeHtml(this._message)}</div>` : ""}
        <nav class="task-tabs" aria-label="Configuration sections">
          ${[["dashboard", "Dashboard", "mdi:view-dashboard-outline"], ["screens", "Customize", "mdi:tune-variant"], ["profiles", "Profiles", "mdi:account-multiple-outline"], ["displays", "Displays", "mdi:monitor-cellphone"], ["more", "More", "mdi:dots-horizontal"]].map(([id, title, icon]) => {
            const selected = this._activeWorkspace === id || (id === "more" && ["integrations", "advanced"].includes(this._activeWorkspace));
            return `<button class="task-tab ${selected ? "selected" : ""}" data-action="select-workspace" data-workspace="${id}"><ha-icon icon="${icon}"></ha-icon>${title}</button>`;
          }).join("")}
        </nav>
        ${this._draft ? `<div class="profile-context"><div class="profile-context-picker"><label>EDITING PROFILE</label><div class="profile-context-choices">${profileButtons}</div></div><span>${escapeHtml(this._draft.screens.length)} screens</span><button class="primary" data-action="save" ${this._saving ? "disabled" : ""}>${this._saving ? "Publishing…" : "Publish"}</button><button data-action="save-draft" ${this._saving ? "disabled" : ""}>Save draft</button></div>` : ""}
        <section class="task-workspace">
          ${this._workspaceEditor({ profiles, displays, dashboards, profileButtons })}
        </section>
        <input id="import-file" type="file" accept="application/json" hidden>
      </main>
      <datalist id="mdi-icon-options">${this._mdiIcons.map((icon) => `<option value="${escapeHtml(icon)}"></option>`).join("")}</datalist>`;
    this.shadowRoot.querySelector(".canvas-options")?.addEventListener("toggle", (event) => { this._canvasOptionsOpen = event.target.open; });
    this.shadowRoot.querySelector(".visual-advanced")?.addEventListener("toggle", (event) => { this._panelAdvancedOpen = event.target.open; });
    const visitBoard = this.shadowRoot.querySelector("butler-doorbell-visits");
    if (visitBoard) {
      import("./butler-doorbell-visits.js?v=1").then(() => {
        const board = this.shadowRoot.querySelector("butler-doorbell-visits");
        if (board) board.hass = this._hass;
      });
    }
    this._wireImport();
    this._wireQuickCommandPanels();
    this._clarifyPopupDetails();
    this._addBindingPresentationControls();
    this._addFreeformLayoutControls();
    this._simplifyTapControls();
    this._updateSelectors();
  }

  _clarifyPopupDetails() {
    const heading = this.shadowRoot.querySelector(".attribute-picker h3");
    if (!heading) return;
    heading.textContent = "CARD + CONTROL DETAILS";
    heading.nextElementSibling.textContent = "Tap opens controls by default. When tap is assigned to an action, press and hold opens controls instead.";
  }

  _addBindingPresentationControls() {
    const nameInput = this.shadowRoot.querySelector(".editor-modal [data-binding-name]");
    if (!nameInput || this.shadowRoot.querySelector("[data-binding-group]")) return;
    const binding = this._bindingAt(nameInput);
    const location = `data-screen="${nameInput.dataset.screen}" data-section="${nameInput.dataset.section}" data-binding="${nameInput.dataset.binding}"`;
    const group = document.createElement("label");
    group.innerHTML = `PANEL GROUP<input data-binding-group ${location} value="${escapeHtml(binding.group || "")}" placeholder="Optional group heading" maxlength="100">`;
    const display = document.createElement("label");
    display.innerHTML = `DISPLAY AS<select data-binding-display-mode ${location}><option value="row" ${binding.display_mode !== "tile" ? "selected" : ""}>Information row</option><option value="tile" ${binding.display_mode === "tile" ? "selected" : ""}>Compact button</option></select>`;
    const appearance = document.createElement("details");
    appearance.className = "tile-appearance-settings";
    appearance.innerHTML = `<summary>Tile size and shape</summary><div class="tile-appearance-fields"><label>WIDTH<select data-binding-card-width ${location}>${[1, 2, 3, 4].map((width) => `<option value="${width}" ${Number(binding.card_width || 2) === width ? "selected" : ""}>${width} columns</option>`).join("")}</select></label><label>HEIGHT<select data-binding-card-height ${location}>${[1, 2].map((height) => `<option value="${height}" ${Number(binding.card_height || 1) === height ? "selected" : ""}>${height} rows</option>`).join("")}</select></label><label>SHAPE<select data-binding-card-shape ${location}>${[["cut", "Angled"], ["square", "Square"], ["rounded", "Rounded"], ["pill", "Pill"]].map(([shape, title]) => `<option value="${shape}" ${(binding.card_shape || "cut") === shape ? "selected" : ""}>${title}</option>`).join("")}</select></label></div>`;
    nameInput.parentElement.after(group, display, appearance);
  }

  _addFreeformLayoutControls() {
    this.shadowRoot.querySelectorAll(".panel-controls").forEach((controls) => {
      if (controls.querySelector("[data-freeform-dimensions]")) return;
      const moveButton = controls.querySelector('[data-action="move-section"]');
      if (!moveButton) return;
      const screenIndex = Number(moveButton.dataset.screen);
      const sectionIndex = Number(moveButton.dataset.index);
      const screen = this._draft?.screens[screenIndex];
      const section = screen?.sections[sectionIndex];
      if (screen?.composition !== "freeform_grid" || !section) return;
      const dimensions = document.createElement("div");
      dimensions.className = "panel-dimensions";
      dimensions.dataset.freeformDimensions = "";
      [["column_span", "WIDTH", 1, Number(screen.grid_columns || 4), 2], ["row_span", "HEIGHT", 1, 8, 1], ["grid_column", "START COLUMN", 0, Number(screen.grid_columns || 4), 0], ["grid_row", "START ROW", 0, 40, 0]].forEach(([field, title, minimum, maximum, fallback]) => {
        const labelElement = document.createElement("label");
        labelElement.className = "panel-dimension";
        const span = document.createElement("span");
        span.textContent = title;
        const select = document.createElement("select");
        select.dataset.screen = String(screenIndex);
        select.dataset.section = String(sectionIndex);
        select.dataset.field = field;
        for (let value = minimum; value <= maximum; value += 1) {
          const option = document.createElement("option");
          option.value = String(value);
          option.textContent = value === 0 ? "Automatic" : String(value);
          option.selected = Number(section[field] ?? fallback) === value;
          select.append(option);
        }
        labelElement.append(span, select);
        dimensions.append(labelElement);
      });
      controls.prepend(dimensions);
    });
  }

  _simplifyTapControls() {
    this.shadowRoot.querySelectorAll(".editor-modal select[data-binding-tap-mode]").forEach((select) => {
      select.querySelector('option[value="more_info"]')?.remove();
      const defaultOption = select.querySelector('option[value="none"]');
      if (defaultOption) defaultOption.textContent = "Default: open controls";
      const toggleOption = select.querySelector('option[value="toggle"]');
      if (toggleOption) toggleOption.textContent = "Toggle / run (hold for controls)";
      const activateOption = select.querySelector('option[value="activate"]');
      if (activateOption) activateOption.textContent = "Activate (hold for controls)";
    });
  }

  _workspaceEditor({ profiles, displays, dashboards, profileButtons }) {
    if (this._activeWorkspace === "dashboard") return this._dashboardWorkspace(dashboards);
    if (this._activeWorkspace === "profiles") return this._profilesWorkspace(profileButtons);
    if (this._activeWorkspace === "displays") return this._displayAssignments(displays, profiles);
    if (this._activeWorkspace === "more") return this._moreWorkspace();
    if (this._activeWorkspace === "integrations") return `<div class="more-back"><button data-action="select-workspace" data-workspace="more">← More</button></div>${this._conversationBackends()}`;
    if (this._activeWorkspace === "advanced") return `<div class="more-back"><button data-action="select-workspace" data-workspace="more">← More</button></div>${this._advancedWorkspace(dashboards)}`;
    return this._draft ? this._profileEditor() : "<div class='empty'>Create a profile before adding screens.</div>";
  }

  _moreWorkspace() {
    return `<section class="settings-page"><div class="settings-heading"><div><p class="eyebrow">MORE OPTIONS</p><h2>Setup and maintenance</h2><p>These options are usually only needed during setup or when moving profiles.</p></div></div><div class="advanced-grid"><button class="more-option" data-action="select-workspace" data-workspace="integrations"><ha-icon icon="mdi:puzzle-outline"></ha-icon><span><strong>Conversation backends</strong><small>Check which Home Assistant voice backends are ready.</small></span><ha-icon icon="mdi:chevron-right"></ha-icon></button><button class="more-option" data-action="select-workspace" data-workspace="advanced"><ha-icon icon="mdi:swap-horizontal"></ha-icon><span><strong>Import or export profiles</strong><small>Move a profile between Home Assistant systems.</small></span><ha-icon icon="mdi:chevron-right"></ha-icon></button></div></section>`;
  }

  _dashboardWorkspace(dashboards) {
    const selectedPath = this._lovelaceDashboardPath || dashboards[0]?.path || "";
    const views = this._lovelaceSource?.path === selectedPath ? this._lovelaceSource.config.views || [] : [];
    const selectedTarget = this._activeScreenId || this._draft?.default_screen_id || "";
    return `<section class="settings-page"><div class="settings-heading"><div><p class="eyebrow">QUICK SETUP</p><h2>Build from Home Assistant</h2><p>Choose any Lovelace dashboard you maintain. Build a complete Butler profile, or import one new page into the profile you are editing.</p></div></div><div class="dashboard-start"><label>HOME ASSISTANT DASHBOARD<select id="lovelace-dashboard">${dashboards.map((dashboard) => `<option value="${escapeHtml(dashboard.path)}" ${dashboard.path === selectedPath ? "selected" : ""}>${escapeHtml(dashboard.title)}</option>`).join("")}</select></label><div class="button-row"><button class="primary" data-action="import-lovelace" ${dashboards.length ? "" : "disabled"}><ha-icon icon="mdi:auto-fix"></ha-icon>Build Complete Profile</button><button data-action="load-lovelace-pages" ${dashboards.length ? "" : "disabled"}><ha-icon icon="mdi:view-dashboard-outline"></ha-icon>Choose a Page</button></div>${dashboards.length ? "" : `<small>No Lovelace dashboards are available to import.</small>`}</div>${views.length ? `<div class="dashboard-import"><h2>Import one page</h2><p>Add a newly created Lovelace view without rebuilding the rest of this Butler profile, or replace one existing screen while keeping its navigation link.</p><label>LOVELACE PAGE<select id="lovelace-view">${views.map((view, index) => `<option value="${index}" ${index === this._lovelaceViewIndex ? "selected" : ""}>${escapeHtml(view.title || view.path || `Page ${index + 1}`)}</option>`).join("")}</select></label><label>IMPORT ACTION<select id="lovelace-import-mode"><option value="add" ${this._lovelaceImportMode === "add" ? "selected" : ""}>Add as a new Butler screen</option><option value="replace" ${this._lovelaceImportMode === "replace" ? "selected" : ""}>Replace an existing Butler screen</option></select></label><label>EXISTING BUTLER SCREEN<select id="lovelace-target-screen" ${this._lovelaceImportMode === "replace" ? "" : "disabled"}>${(this._draft?.screens || []).map((screen) => `<option value="${escapeHtml(screen.screen_id)}" ${screen.screen_id === selectedTarget ? "selected" : ""}>${escapeHtml(screen.title)}</option>`).join("")}</select></label><button class="primary" data-action="import-lovelace-page" ${this._draft ? "" : "disabled"}><ha-icon icon="mdi:page-next-outline"></ha-icon>${this._lovelaceImportMode === "replace" ? "Replace Butler Screen" : "Add Page to Profile"}</button>${this._draft ? "" : "<small>Build or select a Butler profile before importing one page.</small>"}</div>` : ""}<div class="home-mode-note"><ha-icon icon="mdi:tune-variant"></ha-icon><span><strong>Your customizations stay available</strong><small>Customize layouts, cards, entities, scenes, scripts, automations, and advanced panels before saving.</small></span></div></section>`;
  }

  _profilesWorkspace(profileButtons) {
    const profile = this._draft;
    const weatherEntities = Object.values(this._hass?.states || {})
      .filter((state) => state.entity_id.startsWith("weather."))
      .sort((left, right) => (left.attributes.friendly_name || left.entity_id).localeCompare(right.attributes.friendly_name || right.entity_id));
    return `<section class="settings-page"><div class="settings-heading"><div><p class="eyebrow">PROFILES</p><h2>Dashboard profiles</h2><p>Create and save a profile here, then open Customize to edit its screens and cards.</p></div><div class="button-row"><button data-action="new">New profile</button><button data-action="duplicate" ${profile ? "" : "disabled"}>Duplicate</button><button class="primary" data-action="save" ${profile && !this._saving ? "" : "disabled"}>${this._saving ? "Saving..." : "Save Profile"}</button></div></div><div class="profiles-layout"><div class="profile-list"><label>AVAILABLE PROFILES</label><div class="profile-choices">${profileButtons}</div></div>${profile ? `<div class="profile-settings"><div class="field"><label>PROFILE NAME</label><input data-profile-field="name" value="${escapeHtml(profile.name)}"></div><div class="field"><label>GREETING WEATHER</label><select data-greeting-weather><option value="">No weather summary</option>${weatherEntities.map((state) => `<option value="${escapeHtml(state.entity_id)}" ${state.entity_id === profile.greeting_weather_entity_id ? "selected" : ""}>${escapeHtml(state.attributes.friendly_name || state.entity_id)}</option>`).join("")}</select></div><div class="field"><label>START PAGE</label>${profile.layout_center ? `<select data-profile-field="default_screen_id">${profile.screens.map((page) => `<option value="${escapeHtml(page.screen_id)}" ${page.screen_id === profile.default_screen_id ? "selected" : ""}>${escapeHtml(page.title)}</option>`).join("")}</select>` : `<button data-action="enable-layout-center">Enable flexible pages</button>`}</div><button class="danger profile-delete" data-action="delete-profile" ${profile.profile_id === "default" ? "disabled" : ""}><ha-icon icon="mdi:delete-outline"></ha-icon>Delete profile</button></div>` : "<div class='empty'>No profile selected.</div>"}</div></section>`;
  }

  _advancedWorkspace(dashboards) {
    return `<section class="settings-page"><div class="settings-heading"><div><p class="eyebrow">ADVANCED</p><h2>Profile maintenance</h2><p>Move complete profile definitions between Home Assistant systems.</p></div></div><div class="advanced-grid"><article><h2>Profile file</h2><p>Import or export the selected profile as JSON.</p><div class="button-row"><button data-action="import">Import</button><button data-action="export" ${this._draft ? "" : "disabled"}>Export</button></div></article></div></section>`;
  }

  _profileEditor() {
    const profile = this._draft;
    const draftOptions = (this._draftLibrary?.drafts || []).map((draft) =>
      `<button data-action="open-draft" data-profile-id="${escapeHtml(draft.profile_id)}">${escapeHtml(draft.name)}</button>`
    ).join("");
    const restore = this._draftLibrary?.restorable_profile_ids?.includes(profile.profile_id)
      ? '<button data-action="restore-profile">Restore previous publication</button>' : "";
    const activeScreen = profile.screens.find((screen) => screen.screen_id === this._activeScreenId) || profile.screens[0];
    const pageIndex = profile.screens.indexOf(activeScreen);
    const activeLayout = editingLayout(this, pageIndex);
    const viewButtons = [activeScreen, ...(activeScreen.views || [])].map((view) =>
      `<button data-action="select-page-view" data-view-id="${escapeHtml(view === activeScreen ? "" : view.screen_id)}" aria-pressed="${view === activeLayout}">${escapeHtml(view === activeScreen ? "Main view" : view.title)}</button>`
    ).join("");
    return `
      ${this._displayEditorContext()}
      ${this._designChat(activeScreen)}
      ${draftOptions || restore ? `<div class="button-row" aria-label="Saved drafts"><span>Saved drafts</span>${draftOptions}${restore}</div>` : ""}
      <div class="screen-workspace"><aside class="screen-list"><div class="screen-list-heading"><label>2 · CHOOSE A SCREEN</label><button class="add-screen-tab" title="Add dashboard" data-action="add-screen">+</button></div>
        ${profile.screens.map((screen) => `<button class="screen-tab ${screen.screen_id === activeScreen.screen_id ? "selected" : ""}" data-action="select-screen" data-screen-id="${escapeHtml(screen.screen_id)}">${escapeHtml(screen.title)}</button>`).join("")}
      </aside><div class="screens"><div class="button-row" aria-label="Views">${viewButtons}<button data-action="add-page-view">Add view</button>${activeLayout !== activeScreen ? '<button data-action="remove-page-view">Remove view</button>' : ""}</div>${this._screenEditor(activeLayout, pageIndex, activeScreen)}</div></div>
      ${this._renderEditorDialog()}`;
  }

  _designChat(page) {
    const state = this._designAI || {};
    const agents = state.agents || [];
    const messages = (state.messages || []).map(({speaker, text}) =>
      `<p><strong>${speaker === "user" ? "You" : "Design AI"}</strong> ${escapeHtml(text)}</p>`
    ).join("");
    return `<section class="section-block"><button data-action="toggle-design-ai" aria-expanded="${Boolean(state.open)}">Design with AI</button>
      ${state.open ? `<div data-design-chat>
        ${agents.length ? `
          <label>Design agent<select data-design-agent>${agents.map((agent) => `<option value="${escapeHtml(agent.entity_id)}" ${agent.entity_id === state.agent ? "selected" : ""}>${escapeHtml(agent.name)}</option>`).join("")}</select></label>
          <label>Scope<select data-design-mode><option value="new" ${state.mode !== "edit" ? "selected" : ""}>Add a new page</option><option value="edit" ${state.mode === "edit" ? "selected" : ""}>Edit ${escapeHtml(page.title)}</option></select></label>
          <div aria-live="polite">${messages}</div>
          <label>What would you like to design?<textarea data-design-prompt maxlength="4000" rows="3" placeholder="Build a garage page with my door sensor and temperature.">${escapeHtml(state.prompt || "")}</textarea></label>
          <button data-action="send-design-ai" ${state.busy ? "disabled" : ""}>${state.busy ? "Designing…" : "Send"}</button>
          <p>Review proposed changes in the canvas before publishing.</p>`
          : `<p>${state.loading ? "Checking compatible agents…" : "Configure a conversation agent with Butler Dashboard Design as its only tool set."}</p><button data-action="load-design-agents">Refresh agents</button>`}
        ${state.error ? `<p role="alert">${escapeHtml(state.error)}</p>` : ""}
      </div>` : ""}
    </section>`;
  }

  async _loadDesignAgents() {
    const state = this._designAI;
    if (state.loading) return;
    state.loading = true;
    state.error = "";
    this._render();
    try {
      const {agents} = await this._hass.callWS({type: "biofects_butler/dashboard_design_agents"});
      state.agents = agents;
    } catch (error) {
      state.error = error?.message || "Could not load design agents.";
    } finally {
      state.loading = false;
      this._render();
    }
  }

  async _sendDesignPrompt() {
    const state = this._designAI;
    const editor = this.shadowRoot.querySelector("[data-design-chat]");
    const prompt = editor?.querySelector("[data-design-prompt]")?.value.trim();
    if (!prompt || state.busy) return;
    const agent = editor.querySelector("[data-design-agent]").value;
    const mode = editor.querySelector("[data-design-mode]").value;
    const current = this._draft;
    const draft = JSON.stringify(current);
    const pageId = this._activeScreenId || current.default_screen_id;
    const scope = `${agent}:${current.profile_id}:${pageId}:${mode}`;
    if (state.scope !== scope) {
      state.conversationId = null;
      state.messages = [];
    }
    Object.assign(state, {scope, agent, mode, busy: true, prompt: "", error: ""});
    state.messages.push({speaker: "user", text: prompt});
    this._render();
    try {
      const result = await this._hass.callWS({
        type: "biofects_butler/design_dashboard", agent_id: agent, mode,
        page_id: pageId, profile: JSON.parse(draft), prompt,
        ...(state.conversationId ? {conversation_id: state.conversationId} : {}),
      });
      state.conversationId = result.conversation_id;
      state.messages.push({speaker: "assistant", text: result.message});
      if (result.profile && JSON.stringify(this._draft) === draft) {
        const newPage = result.profile.screens.find((page) => !current.screens.some((old) => old.screen_id === page.screen_id));
        this._draft = result.profile;
        this._activeScreenId = newPage?.screen_id || pageId;
        this._activeViewId = null;
        this._activeSectionSlot = null;
        this._canvasCard = null;
        if (newPage) {
          state.mode = "edit";
          state.scope = `${agent}:${current.profile_id}:${newPage.screen_id}:edit`;
        }
        this._message = "AI draft ready to review. Displays still use the published layout.";
      } else if (result.profile) {
        state.error = "The layout changed while the agent was working. Send the request again to use the latest draft.";
      }
    } catch (error) {
      state.error = error?.message || "The design request failed.";
      state.prompt = prompt;
    } finally {
      state.busy = false;
      this._render();
    }
  }

  _conversationBackends() {
    const backends = this._setupOptions?.backends || [];
    return `<div class="dashboard-import backend-config"><h2>Conversation Backends</h2>${backends.map((backend) => {
      const configure = backend.state === "needs_configuration" && backend.configuration_url
        ? `<a class="backend-configure" href="${escapeHtml(backend.configuration_url)}">Configure</a>`
        : "";
      return `<div class="backend-row"><span><strong>${escapeHtml(backend.name)}</strong><small>${escapeHtml(label(backend.state || "unavailable"))}</small></span>${configure}</div>`;
    }).join("") || `<small>No conversation backends reported.</small>`}</div>`;
  }

  _screenEditor(screen, screenIndex, page = screen) {
    if (screen.screen_id === "home" && screen.composition === "radial_command_overview") this._ensureHomeSidebarBlueprint(screen);
    const missingSlots = COMPOSITIONS[screen.composition].filter((slot) => !screen.sections.some((section) => section.slot === slot));
    const activeSection = screen.sections.find((section) => section.slot === this._activeSectionSlot) || screen.sections[0];
    const activeSectionIndex = activeSection ? screen.sections.indexOf(activeSection) : -1;
    this._activeSectionSlot = activeSection?.slot || null;
    return `
      <article class="screen-card">
        <div class="editor-save-bar"><span>Editing <strong>${escapeHtml(screen.title)}</strong><small>Changes stay in this editor until you save.</small></span><button class="primary" data-action="save" ${this._saving ? "disabled" : ""}>${this._saving ? "Saving…" : "Save changes"}</button></div>
        <div class="screen-head canvas-toolbar">
          <div class="field grow"><label>${screen === page ? "PAGE NAME" : "VIEW NAME"}</label><input data-screen="${screenIndex}" data-field="title" value="${escapeHtml(screen.title)}"></div>
          <div class="field screen-font-scale"><label>TEXT SCALE %</label><input data-screen="${screenIndex}" data-field="font_scale" type="number" min="75" max="175" step="5" value="${Number(screen.font_scale || 100)}"></div>
          ${screen !== page || (!this._draft.layout_center && screen.screen_id === "home") ? "" : `<button class="icon" title="Move screen up" data-action="move-screen" data-index="${screenIndex}" data-direction="-1">↑</button><button class="icon" title="Move screen down" data-action="move-screen" data-index="${screenIndex}" data-direction="1">↓</button>`}
          ${screen === page ? `<button class="danger" data-action="remove-screen" data-index="${screenIndex}" ${this._draft.screens.length === 1 || (!this._draft.layout_center && screen.screen_id === "home") ? "disabled" : ""}>Delete page</button>` : ""}
        </div>
        <details class="page-layout-options"><summary>Change page layout</summary>
        ${this._draft.layout_center && screen.composition === "freeform_grid"
          ? "<p>Choose a starting arrangement from Grid options, then move and resize panels on the canvas.</p>"
          : `<label class="layout-label">PAGE LAYOUT</label><div class="layout-choices">${Object.entries(LAYOUTS).map(([composition, layout]) => this._layoutChoice(composition, layout, screen.composition, screenIndex)).join("")}</div>`}
        ${screen.composition === "radial_command_overview" ? `<div class="field"><label>COMMAND CENTER ARRANGEMENT</label><select data-screen="${screenIndex}" data-field="command_layout">${Object.entries({console: "Console — compact assistant, wide home status", orbital: "Original — centered assistant with side menus", observatory: "Observatory — large projection, stacked instruments", wings: "Wings — status rail and information flank the assistant"}).map(([value, title]) => `<option value="${value}" ${(screen.command_layout && screen.command_layout !== "theme_default" ? screen.command_layout : "orbital") === value ? "selected" : ""}>${title}</option>`).join("")}</select><small>Home Assistant controls this arrangement for every display theme. Phone layouts stack to fit.</small></div>` : ""}
        </details>
        ${screen.composition !== "freeform_grid" ? this._simplePanelControls(screen, screenIndex, activeSection) : ""}
        ${screen.sections.some((section) => section.type === "doorbell_visits") ? "<butler-doorbell-visits></butler-doorbell-visits>" : ""}
        ${this._layoutPreview(screen, screenIndex, activeSection)}
        <div class="panel-picker"><div class="panel-picker-heading"><strong>PANELS</strong><small>Select one to edit</small></div><div class="panel-picker-list">${screen.sections.map((section) => `<button class="panel-picker-item ${section === activeSection ? "selected" : ""}" data-action="select-panel" data-panel-slot="${escapeHtml(section.slot)}"><ha-icon icon="mdi:view-grid-outline"></ha-icon><span>${escapeHtml(section.title || this._slotLabel(section.slot, screen))}</span><small>${escapeHtml(label(section.type))}</small></button>`).join("")}</div></div>
        <details class="add-panel"><summary>Add panel</summary><div class="panel-toolbar">${screen.composition === "freeform_grid"
          ? SECTION_TYPES.map((type) => `<button data-action="add-freeform-section" data-screen="${screenIndex}" data-panel-type="${type}" ${screen.sections.length >= 20 ? "disabled" : ""}><ha-icon icon="mdi:plus"></ha-icon>${label(type)}</button>`).join("") || `<small>Panel limit reached.</small>`
          : missingSlots.map((slot) => `<button data-action="add-section" data-screen="${screenIndex}" data-slot="${slot}"><ha-icon icon="mdi:plus"></ha-icon>${escapeHtml(this._slotLabel(slot, screen))}</button>`).join("") || `<small>All panel positions are in use.</small>`}</div></details>
        ${screen.composition === "freeform_grid" ? `<details class="visual-advanced" ${this._panelAdvancedOpen ? "open" : ""}><summary>Advanced panel settings</summary>` : ""}<div class="focused-panel-editor">${activeSection ? this._sectionEditor(activeSection, screen, screenIndex, activeSectionIndex) : `<div class="empty-panels">Add a panel to build this dashboard.</div>`}</div>${screen.composition === "freeform_grid" ? "</details>" : ""}
      </article>`;
  }

  _simplePanelControls(screen, screenIndex, activeSection) {
    if (!activeSection) return "";
    const index = screen.sections.indexOf(activeSection);
    const grid = screen.composition === "freeform_grid";
    const columns = Number(screen.grid_columns || 4);
    const position = grid ? dashboardGridPlacements(screen, columns)[index] : null;
    const choices = {top_left:"Upper left", top_right:"Upper right", bottom:"Below all panels"};
    const attrs = `data-screen="${screenIndex}" data-section="${index}"`;
    return `<section class="simple-panel-controls" aria-label="Arrange selected panel"><label>Selected panel<select data-quick-panel data-screen="${screenIndex}">${screen.sections.map((section, i) => `<option value="${i}" ${i === index ? "selected" : ""}>${escapeHtml(section.title || this._slotLabel(section.slot, screen))}</option>`).join("")}</select></label>${grid ? `<label>Place panel<select data-quick-position ${attrs}><option value="">Choose a position…</option>${Object.entries(choices).map(([value, title]) => `<option value="${value}">${escapeHtml(title)}</option>`).join("")}</select></label>` : ""}${grid ? `<div class="panel-step-buttons" role="group" aria-label="Move selected panel">${[["left","←","Move panel left"],["up","↑","Move panel up"],["down","↓","Move panel down"],["right","→","Move panel right"]].map(([direction, icon, title]) => `<button data-action="nudge-panel" ${attrs} data-direction="${direction}" aria-label="${title}" ${(direction === "left" && position.column === 0) || (direction === "right" && position.column + position.width >= columns) || (direction === "up" && position.row === 0) || (direction === "down" && position.row >= 39) ? "disabled" : ""}>${icon}</button>`).join("")}</div><label>Width<select data-quick-size="column_span" ${attrs}>${Array.from({length:columns},(_,i)=>i+1).map(n=>`<option value="${n}" ${n === Number(activeSection.column_span || 2) ? "selected" : ""}>${n} of ${columns} columns</option>`).join("")}</select></label><label>Height<select data-quick-size="row_span" ${attrs}>${Array.from({length:8},(_,i)=>i+1).map(n=>`<option value="${n}" ${n === Number(activeSection.row_span || 1) ? "selected" : ""}>${n} ${n === 1 ? "row" : "rows"}</option>`).join("")}</select></label><button data-action="undo-grid" data-screen="${screenIndex}" ${this._gridHistory?.get(`${this._draft.profile_id}:${screen.screen_id}`)?.length ? "" : "disabled"}>Undo layout</button>` : ""}<p>${grid ? "If a position is occupied, panels move down to avoid overlap. Undo restores the previous layout. Phone previews use panel reading order." : "This template fixes panel positions. Select a panel to edit its contents. Open “Change page layout” and choose Visual designer for free placement."}</p></section>`;
  }

  _adjustPanel(screenIndex, sectionIndex, change, value) {
    const screen = editingLayout(this, screenIndex), section = screen?.sections[sectionIndex];
    if (!section) return;
    if (screen.composition !== "freeform_grid") return;
    const columns = Number(screen.grid_columns || 4);
    const placements = dashboardGridPlacements(screen, columns), p = placements[sectionIndex];
    this._rememberGridLayout(screen);
    let column = p.column + 1, row = p.row + 1;
    if (change === "position") {
      if (value === "top_left") { column = 1; row = 1; }
      else if (value === "top_right") { column = columns - p.width + 1; row = 1; }
      else if (value === "bottom") { column = 1; row = Math.max(0,...placements.filter((_,i)=>i!==sectionIndex).map(p=>p.row+p.height)) + 1; }
    } else if (change === "nudge") {
      column += value === "left" ? -1 : value === "right" ? 1 : 0;
      row += value === "up" ? -1 : value === "down" ? 1 : 0;
    } else if (["column_span", "row_span"].includes(change)) {
      section[change] = Math.max(1,Math.min(change === "column_span" ? columns : 8,Number(value)));
      column = Math.min(column, columns - Number(section.column_span || 2) + 1);
    }
    section.grid_column = Math.max(1, Math.min(columns - Number(section.column_span || 2) + 1, column));
    section.grid_row = Math.max(1, Math.min(40,row));
    this._gridViewport = "desktop";
    this._message = "Layout updated in the editor. Save changes to apply it to your displays.";
  }

  _gridDesigner(screen, screenIndex, activeSection) {
    const configured = Number(screen.grid_columns || 4);
    const viewport = this._gridViewport || "desktop";
    const columns = viewport === "phone" ? 1 : viewport === "tablet" ? Math.min(configured, 6) : configured;
    const placements = dashboardGridPlacements(responsiveGrid(screen, viewport, columns), columns);
    const rows = Math.max(4, ...placements.map((p) => p.row + p.height + 1));
    const editable = viewport === "desktop";
    const rowPixels = Math.round(Number(screen.grid_row_height || 240) / 2);
    const numeric = (field, title, min, max, fallback) => `<label>${title}<input type="number" data-screen="${screenIndex}" data-field="${field}" min="${min}" max="${max}" value="${Number(screen[field] ?? fallback)}"></label>`;
    const cells = Array.from({length: rows * columns}, (_, index) => {
      const column = index % columns + 1, row = Math.floor(index / columns) + 1;
      return `<button class="canvas-cell" style="grid-column:${column};grid-row:${row}" data-action="place-grid-panel" data-screen="${screenIndex}" data-grid-column="${column}" data-grid-row="${row}" aria-label="Place selected panel at column ${column}, row ${row}" ${!editable || row > 40 ? "disabled" : ""}>${column}·${row}</button>`;
    }).join("");
    const panels = screen.sections.map((section, index) => {
      const p = placements[index];
      return `<article class="canvas-panel ${section === activeSection ? "selected" : ""}" style="grid-column:${p.column + 1}/span ${p.width};grid-row:${p.row + 1}/span ${p.height}" data-action="select-panel" data-panel-slot="${escapeHtml(section.slot)}" data-drop-screen="${screenIndex}" data-drop-section="${index}" ${editable ? `draggable="true" data-panel-drag data-panel-id="${escapeHtml(section.section_id)}" data-panel-screen="${screenIndex}" data-drop-panel="${escapeHtml(section.section_id)}"` : ""}><header class="visual-panel-header"><span>${escapeHtml(section.title || label(section.type))}</span><small>${p.width} × ${p.height}</small><button data-action="duplicate-canvas-panel" data-screen="${screenIndex}" data-section="${index}" title="Duplicate panel">⧉</button></header><div class="visual-panel-cards">${this._designElementPreview(section)}${(section.bindings || []).map((binding, bindingIndex) => this._visualBinding(binding, section, screenIndex, index, bindingIndex)).join("") || `<button class="visual-add-card" data-action="open-entity-picker" data-screen="${screenIndex}" data-section="${index}">+ Add or drop entities</button>`}</div>${editable ? `<span class="canvas-resize" data-resize-screen="${screenIndex}" data-resize-index="${index}" aria-hidden="true" title="Drag to resize">↘</span>` : ""}</article>`;
    }).join("");
    const canvas = `<section class="grid-designer"><div class="canvas-heading"><div><strong>ARRANGE YOUR PANELS</strong><p>Select a panel, then choose a position or use the arrow buttons. Dragging is optional.</p></div><div class="viewport-choices">${["desktop", "tablet", "phone"].map((value) => `<button data-action="grid-viewport" data-viewport="${value}" class="${value === viewport ? "selected" : ""}" aria-pressed="${value === viewport}">${label(value)}</button>`).join("")}</div></div><div class="visual-layout-tools"><button data-action="sections-flow" data-screen="${screenIndex}">Sections · automatic flow</button><details class="canvas-options" ${this._canvasOptionsOpen ? "open" : ""}><summary>Grid options & starting layouts</summary><div class="canvas-settings"><label><input type="checkbox" data-show-page-header data-screen="${screenIndex}" ${screen.show_header !== false ? "checked" : ""}> Show built-in page header</label>${numeric("grid_columns", "GRID COLUMNS", 1, 12, 4)}${numeric("grid_row_height", "ROW HEIGHT (dp)", 80, 400, 240)}${numeric("grid_gap", "PANEL GAP (dp)", 0, 32, 10)}<button data-action="auto-grid" data-screen="${screenIndex}">Auto arrange</button><button data-action="undo-grid" data-screen="${screenIndex}" ${this._gridHistory?.get(`${this._draft.profile_id}:${screen.screen_id}`)?.length ? "" : "disabled"}>Undo layout</button></div><div class="canvas-presets"><span>START WITH AN ARRANGEMENT</span>${[["whole_home", "Whole-home command", "House status, assistant, daily information and quick controls"], ["hero", "Feature + sidebar", "A large main panel beside stacked supporting panels"], ["mosaic", "Mosaic", "Mixed sizes for rooms, weather and media"], ["wall", "Monitor wall", "Equal panels for cameras and status"], ["briefing", "Daily briefing", "A wide lead panel above a row of smaller panels"]].map(([id, title, description]) => `<button title="${description}" data-action="grid-preset" data-screen="${screenIndex}" data-preset="${id}"><span class="preset-sketch preset-${id}"><i></i><i></i><i></i><i></i></span><strong>${title}</strong><small>${description}</small></button>`).join("")}</div><p class="canvas-hint">${editable ? "Positions are preferred starting cells. If panels collide, the later panel moves down to free space. Automatic panels fill remaining gaps." : "Edit phone or tablet overrides in Panel settings. Panels without overrides reflow automatically."} Whole-home command groups panels by purpose; other feature layouts use the selected panel. Your entities and actions stay attached.</p></details></div><div class="canvas-scroll viewport-${viewport}"><div class="advanced-canvas" style="grid-template-columns:repeat(${columns},minmax(0,1fr));grid-template-rows:repeat(${rows},${rowPixels}px);gap:${Number(screen.grid_gap ?? 10) / 3}px">${cells}${panels}</div></div></section>`;
    return `${this._simplePanelControls(screen, screenIndex, activeSection)}<div class="visual-workspace">${this._visualLibrary(screenIndex)}<div class="visual-stage">${canvas}</div>${this._visualInspector(screenIndex)}</div>`;
  }

  _visualBinding(binding, section, screenIndex, sectionIndex, bindingIndex) {
    const state = this._hass?.states?.[binding.target_id];
    const action = (section.actions || []).find((action) => action.gesture === "tap" && (action.source_id || action.target_id) === binding.target_id);
    const selected = this._canvasCard?.sectionId === section.section_id && this._canvasCard?.entityId === binding.target_id;
    const location = `data-screen="${screenIndex}" data-section="${sectionIndex}" data-binding="${bindingIndex}"`;
    return `<button class="visual-entity-card ${binding.display_mode === "tile" ? "is-tile" : "is-row"} ${selected ? "selected" : ""}" style="grid-column:span ${binding.display_mode === "tile" ? Number(binding.card_width || 2) : 4};min-height:${Number(binding.card_height || 1) * 52}px;border-radius:${({pill:"999px",rounded:"12px",square:"0"})[binding.card_shape] || "4px"}" draggable="true" data-binding-card ${location} data-action="select-canvas-card"><ha-icon icon="${escapeHtml(binding.icon || state?.attributes?.icon || this._defaultIcon(binding.target_id))}"></ha-icon><span><strong>${escapeHtml(binding.name || state?.attributes?.friendly_name || binding.target_id)}</strong><small>${escapeHtml(state?.state || "Unavailable")}${state?.attributes?.unit_of_measurement ? ` ${escapeHtml(state.attributes.unit_of_measurement)}` : ""}</small></span><em>${action?.type === "toggle" ? "Toggle" : action?.type === "activate" ? "Run" : action && action.type !== "more_info" ? "Custom" : "Controls"}</em></button>`;
  }

  _visualLibrary(screenIndex) {
    return `<aside class="visual-library"><h2>Add to your design</h2><p>Drag a panel onto the grid. Drop entities into panels or onto empty space to make a new panel.</p><div class="visual-panel-library">${[["entity_controls","Entity section"],["heading","Heading"],["text","Text / greeting"],["image","Image / logo"],["assistant","Theme visual"],["weather","Weather"],["cameras","Cameras"],["media","Media"],["events","Agenda"],["form","Form"],["list_detail","List and detail"],["quick_commands","Actions"]].map(([type,title]) => `<button draggable="true" data-library-panel="${type}" data-action="add-library-panel" data-screen="${screenIndex}" data-panel-type="${type}">+ ${title}</button>`).join("")}</div><label>Find an entity<input data-library-search data-library-screen="${screenIndex}" value="${escapeHtml(this._libraryQuery || "")}" placeholder="Name, entity ID or domain" autocomplete="off"></label><div class="visual-library-entities">${this._visualLibraryEntities(screenIndex)}</div></aside>`;
  }

  _visualLibraryEntities(screenIndex) {
    const query = (this._libraryQuery || "").toLowerCase().trim();
    const entities = Object.values(this._hass?.states || {}).filter((state) => `${state.entity_id} ${state.attributes?.friendly_name || ""}`.toLowerCase().includes(query)).sort((a,b) => (a.attributes?.friendly_name || a.entity_id).localeCompare(b.attributes?.friendly_name || b.entity_id));
    return `<small>${entities.length} matching entities${entities.length > 150 ? " · first 150 shown; narrow your search" : ""}</small>${entities.slice(0,150).map((state) => `<button draggable="true" data-library-entity="${escapeHtml(state.entity_id)}" data-action="add-library-entity" data-screen="${screenIndex}"><ha-icon icon="${escapeHtml(state.attributes?.icon || this._defaultIcon(state.entity_id))}"></ha-icon><span><strong>${escapeHtml(state.attributes?.friendly_name || state.entity_id)}</strong><small>${escapeHtml(state.entity_id)}</small></span><span aria-hidden="true">+</span></button>`).join("") || "<p>No matching entities.</p>"}`;
  }

  _designElementPreview(section) {
    if (!["heading","text","image"].includes(section.type)) return "";
    const binding = section.bindings?.[0], state = this._hass?.states?.[binding?.target_id];
    const key = binding?.display_attributes?.[0];
    const value = state && !["unknown","unavailable"].includes(state.state) ? (key && key !== "state" ? state.attributes?.[key] : state.state) : null;
    if (section.type === "image") {
      const source = state?.attributes?.entity_picture || value || section.default_image;
      if (source && /^(https?:\/\/|\/(?!\/))/.test(source)) return `<div class="visual-design-preview"><img src="${escapeHtml(source)}" alt="${escapeHtml(section.title || "Center artwork")}" loading="lazy" referrerpolicy="no-referrer"></div>`;
      return '<div class="visual-design-preview">Choose an HA image entity or /local/ image</div>';
    }
    return `<div class="visual-design-preview ${section.type === "heading" ? "design-heading" : ""}">${escapeHtml(value ?? section.secondary_title ?? section.title ?? "Your text")}</div>`;
  }

  _visualPanelInspector(screenIndex) {
    const screen = editingLayout(this, screenIndex);
    const index = screen.sections.findIndex((section) => section.slot === this._activeSectionSlot), section = screen.sections[index];
    if (!section) return '<aside class="visual-inspector"><h2>Page elements</h2><p>Add a heading, text, image, weather panel or controls from the library. Theme visuals are optional.</p></aside>';
    const location = `data-screen="${screenIndex}" data-section="${index}"`;
    const decorative = ["heading","text","image"].includes(section.type);
    return `<aside class="visual-inspector"><h2>Panel settings</h2><label>Title / label<input data-design-title ${location} maxlength="80" value="${escapeHtml(section.title || "")}"></label><label>Element type<select data-section-type ${location}>${SECTION_TYPES.map((type) => `<option value="${type}" ${section.type === type ? "selected" : ""}>${label(type)}</option>`).join("")}</select></label>${this._panelTransfer(screenIndex, index)}${this._responsiveSettings(section, screen, screenIndex, index)}${this._listDetailSettings(section, screenIndex, index)}${["heading","text"].includes(section.type) ? `<label>Text size %<input type="number" min="60" max="140" data-screen="${screenIndex}" data-section="${index}" data-field="content_scale" value="${Number(section.content_scale || 100)}"></label><label>Text fallback<textarea data-design-text ${location} maxlength="80">${escapeHtml(section.secondary_title || "")}</textarea></label><p>Use an input_text helper or template sensor as the first entity for a live title, greeting or message. It overrides the fallback when available.</p>` : ""}${section.type === "image" ? `<label>Image fallback<input data-design-image ${location} value="${escapeHtml(section.default_image || "")}" placeholder="/local/my-logo.png"></label><p>Bind an image entity, or a helper containing an image URL. The entity picture takes precedence; the fallback is used if unavailable.</p>` : ""}<button data-action="open-entity-picker" ${location}>${decorative ? "Choose Home Assistant source" : "Add entities"}</button><p>${decorative ? "The first entity supplies the content. Select its card to choose a state attribute in More card options." : "Select a card on the canvas to change its appearance or tap behavior."} Theme artwork, labels and weather can be replaced with separate movable elements.</p><button class="danger" data-action="remove-section" data-screen="${screenIndex}" data-index="${index}">Remove element</button></aside>`;
  }

  _visualInspector(screenIndex) {
    const screen = editingLayout(this, screenIndex);
    const sectionIndex = screen.sections.findIndex((section) => section.section_id === this._canvasCard?.sectionId);
    const section = screen.sections[sectionIndex];
    const bindingIndex = section?.bindings.findIndex((binding) => binding.target_id === this._canvasCard?.entityId) ?? -1;
    const binding = section?.bindings[bindingIndex];
    if (!binding) return this._visualPanelInspector(screenIndex);
    const location = `data-screen="${screenIndex}" data-section="${sectionIndex}" data-binding="${bindingIndex}"`;
    const action = (section.actions || []).find((action) => action.gesture === "tap" && (action.source_id || action.target_id) === binding.target_id);
    const type = action?.type || "more_info";
    const custom = !["more_info","toggle","activate"].includes(type);
    return `<aside class="visual-inspector"><h2>Card settings</h2><small>${escapeHtml(binding.target_id)}</small><label>Name<input data-binding-name ${location} maxlength="100" value="${escapeHtml(binding.name || "")}" placeholder="Entity name"></label><label>Appearance<select data-binding-display-mode ${location}><option value="row" ${binding.display_mode !== "tile" ? "selected" : ""}>Information row</option><option value="tile" ${binding.display_mode === "tile" ? "selected" : ""}>Tile / button</option></select></label><label>On tap<select data-binding-tap-mode ${location}>${custom ? '<option value="custom" selected disabled>Custom action (advanced)</option>' : ""}<option value="more_info" ${type === "more_info" ? "selected" : ""}>Open controls</option><option value="toggle" ${type === "toggle" ? "selected" : ""}>Toggle entity</option><option value="activate" ${type === "activate" ? "selected" : ""} ${/^(scene|script|automation)\./.test(binding.target_id) ? "" : "disabled"}>Run scene / script / automation</option></select></label><p>Changing a card here edits the design. It does not operate the entity.</p><label>Tile width<select data-binding-card-width ${location}>${[1,2,3,4].map((n) => `<option value="${n}" ${Number(binding.card_width || 2) === n ? "selected" : ""}>${n} columns</option>`).join("")}</select></label><label>Tile height<select data-binding-card-height ${location}>${[1,2].map((n) => `<option value="${n}" ${Number(binding.card_height || 1) === n ? "selected" : ""}>${n} rows</option>`).join("")}</select></label><div class="card-order-buttons"><button data-action="reorder-canvas-card" ${location} data-direction="-1" ${bindingIndex === 0 ? "disabled" : ""}>Move card up</button><button data-action="reorder-canvas-card" ${location} data-direction="1" ${bindingIndex === section.bindings.length - 1 ? "disabled" : ""}>Move card down</button></div><label>Move to panel<select data-move-canvas-card ${location}>${screen.sections.map((candidate,i) => `<option value="${i}" ${i === sectionIndex ? "selected" : ""}>${escapeHtml(candidate.title || label(candidate.type))}</option>`).join("")}</select></label>${this._cardTransfer(screenIndex, sectionIndex, bindingIndex)}<button data-action="edit-binding" ${location}>More card options</button><button class="danger" data-action="remove-binding" ${location}>Remove card</button></aside>`;
  }

  _addCanvasEntity(screenIndex, sectionIndex, entityId, cell = null) {
    const screen = editingLayout(this, screenIndex);
    if (!screen || !this._hass?.states?.[entityId]) return;
    let section = screen.sections[sectionIndex];
    if (!section) {
      if (screen.sections.length >= 20) { this._message = "This screen has 20 panels. Add the entity to an existing panel."; return; }
      this._addFreeformSection(screenIndex, "entity_controls");
      section = screen.sections[screen.sections.length - 1];
      if (cell) Object.assign(section, {grid_column:cell.column, grid_row:cell.row});
      section.title = this._hass.states[entityId].attributes?.friendly_name || "Entities";
    }
    section.bindings ||= [];
    if (section.bindings.some((binding) => binding.target_id === entityId)) { this._message = "That entity is already in this panel."; return; }
    if (section.bindings.length >= 100 || (section.actions || []).length >= 20) { this._message = "This panel is full. Add another panel for more cards."; return; }
    section.bindings.push({kind:"entity", target_id:entityId, display_mode:"tile", card_width:2});
    section.actions ||= [];
    section.actions.push({gesture:"tap",type:"more_info",target_id:entityId});
    this._activeSectionSlot = section.slot;
    this._canvasCard = {sectionId:section.section_id,entityId};
    this._message = "";
  }

  _cardTransfer(screenIndex, sectionIndex, bindingIndex) {
    const active = editingLayout(this, screenIndex);
    const options = this._draft.screens.flatMap((page, pageIndex) => [page, ...(page.views || [])].flatMap(
      (view) => view === active || view.composition !== "freeform_grid" ? [] :
        view.sections.map((panel, panelIndex) => `<option value="${pageIndex}:${escapeHtml(view.screen_id)}:${panelIndex}">${escapeHtml([page.title, view === page ? "" : view.title, panel.title || label(panel.type)].filter(Boolean).join(" / "))}</option>`)
    )).join("");
    if (!options) return "";
    const location = `data-screen="${screenIndex}" data-section="${sectionIndex}" data-binding="${bindingIndex}"`;
    return `<details data-card-transfer><summary>Move or copy to another page or view</summary>
      <label>Destination panel<select>${options}</select></label>
      <button data-action="copy-card-to-view" ${location}>Copy card</button><button data-action="move-card-to-view" ${location}>Move card</button>
    </details>`;
  }

  _moveCanvasBinding(source, destinationScreen, destinationSection, before = null) {
    const from = editingLayout(this, source.screen)?.sections[source.section];
    const to = editingLayout(this, destinationScreen)?.sections[destinationSection];
    return transferCanvasBinding(this, from, to, source.binding, before);
  }

  _rememberGridLayout(screen) {
    this._gridHistory ||= new Map();
    const key = `${this._draft.profile_id}:${screen.screen_id}`;
    const fields = ["grid_columns", "grid_row_height", "grid_gap"];
    const panelFields = ["column_span", "row_span", "grid_column", "grid_row"];
    const snapshot = {settings:Object.fromEntries(fields.map((field) => [field, screen[field]])), panels:screen.sections.map((section) => ({id:section.section_id, settings:Object.fromEntries(panelFields.map((field) => [field, section[field]]))}))};
    const history = this._gridHistory.get(key) || [];
    history.push(snapshot);
    this._gridHistory.set(key, history.slice(-20));
  }

  _undoGridLayout(screen) {
    const snapshot = this._gridHistory?.get(`${this._draft.profile_id}:${screen.screen_id}`)?.pop();
    if (!snapshot) return;
    const restore = (target, settings) => Object.entries(settings).forEach(([field, value]) => {
      if (value === undefined) delete target[field]; else target[field] = value;
    });
    restore(screen, snapshot.settings);
    const order = new Map(snapshot.panels.map((saved, index) => [saved.id, index]));
    screen.sections.sort((a, b) => (order.get(a.section_id) ?? order.size) - (order.get(b.section_id) ?? order.size));
    snapshot.panels.forEach((saved) => {
      const section = screen.sections.find((section) => section.section_id === saved.id);
      if (section) restore(section, saved.settings);
    });
  }

  _applyGridPreset(screenIndex, preset) {
    const screen = editingLayout(this, screenIndex);
    if (!screen || screen.composition !== "freeform_grid") return;
    this._rememberGridLayout(screen);
    screen.grid_columns = 12;
    screen.grid_row_height = 120;
    screen.grid_gap = preset === "wall" ? 6 : 12;
    if (preset === "whole_home") {
      const roles = [["status_overview", "security"], ["assistant"], ["weather"], ["media"], ["events"], ["quick_commands", "entity_controls", "climate"]];
      const used = new Set();
      const matched = roles.map((types) => {
        const section = screen.sections.find((section) => types.includes(section.type) && !used.has(section));
        if (section) used.add(section);
        return section;
      });
      const remaining = screen.sections.filter((section) => !used.has(section));
      const slots = matched.map((section) => section || remaining.shift());
      const arranged = [...slots.filter(Boolean), ...remaining];
      const geometry = [[1,1,12,2], [1,3,5,4], [6,3,3,2], [6,5,3,2], [9,3,4,4], [1,7,12,2]];
      slots.forEach((section, index) => {
        if (!section) return;
        const [column,row,width,height] = geometry[index];
        Object.assign(section, {grid_column:column, grid_row:row, column_span:width, row_span:height});
      });
      remaining.forEach((section, index) => Object.assign(section, {grid_column:1 + index % 3 * 4, grid_row:9 + Math.floor(index / 3) * 2, column_span:4, row_span:2}));
      if (arranged.length < 3) arranged.forEach((section, index) => Object.assign(section, {grid_column:1, grid_row:1 + index * 3, column_span:12, row_span:3}));
      screen.sections = arranged;
      return;
    }
    const active = screen.sections.find((section) => section.slot === this._activeSectionSlot);
    const arranged = active && preset !== "wall" ? [active, ...screen.sections.filter((section) => section !== active)] : screen.sections;
    arranged.forEach((section, index) => {
      let column, row, width, height;
      if (preset === "hero") {
        if (index === 0) [column, row, width, height] = [1, 1, 8, 4];
        else if (index < 3) [column, row, width, height] = [9, 1 + (index - 1) * 2, 4, 2];
        else [column, row, width, height] = [1 + ((index - 3) % 3) * 4, 5 + Math.floor((index - 3) / 3) * 2, 4, 2];
      } else if (preset === "mosaic") {
        const block = Math.floor(index / 4) * 4;
        [column, row, width, height] = [[1,1,6,4],[7,1,6,2],[7,3,3,2],[10,3,3,2]][index % 4];
        row += block;
      } else if (preset === "briefing") {
        [column, row, width, height] = index === 0 ? [1,1,12,2] : [1 + ((index - 1) % 3) * 4, 3 + Math.floor((index - 1) / 3) * 2, 4,2];
      } else {
        [column, row, width, height] = [1 + (index % 3) * 4, 1 + Math.floor(index / 3) * 2, 4,2];
      }
      Object.assign(section, {grid_column:column, grid_row:row, column_span:width, row_span:height});
    });
  }

  _layoutChoice(composition, layout, selected, screenIndex) {
    const previewSlots = composition === "freeform_grid" ? ["panel-a", "panel-b", "panel-c", "panel-d", "panel-e"] : COMPOSITIONS[composition];
    return `<button class="layout-choice ${composition === selected ? "selected" : ""}" data-action="select-layout" data-screen="${screenIndex}" data-composition="${composition}"><span class="mini-layout ${composition}">${previewSlots.map((slot) => `<i class="slot-${slot}"></i>`).join("")}</span><strong>${layout.name}</strong><small>${layout.description}</small></button>`;
  }

  _editorDisplay() {
    const profileId = this._draft?.profile_id || this._selectedId;
    const displays = (this._snapshot?.displays || []).filter((display) => this._snapshot?.assignments?.[display.display_id] === profileId);
    return displays.find((display) => display.display_id === this._editorDisplayId)
      || displays.find((display) => DISPLAY_THEMES.includes(this._snapshot?.display_themes?.[display.display_id]))
      || displays[0];
  }

  _displayEditorContext() {
    const displays = this._snapshot?.displays || [];
    const display = this._editorDisplay();
    const profileId = this._draft?.profile_id;
    const shared = displays.filter((item) => this._snapshot?.assignments?.[item.display_id] === profileId);
    return `<section class="display-editor-context"><label>1 · CHOOSE A DISPLAY<select data-editor-display><option value="">Profile preview</option>${displays.map((item) => `<option value="${escapeHtml(item.display_id)}" ${item.display_id === display?.display_id ? "selected" : ""}>${escapeHtml(item.name || item.model)}</option>`).join("")}</select></label><div><strong>${escapeHtml(display?.name || "Profile preview")}</strong><small>${display ? `Theme: ${escapeHtml(label(this._snapshot?.display_themes?.[display.display_id] || "butler_neon"))}. ` : ""}Choose a screen, then click a panel to edit its cards. Save Profile sends your changes to its assigned displays.</small>${shared.length > 1 ? `<small class="shared-profile-note">Shared profile: saving updates ${escapeHtml(shared.map((item) => item.name || item.model).join(", "))}.</small>` : ""}</div></section>`;
  }

  _editDisplay(displayId) {
    const profileId = this._snapshot?.assignments?.[displayId];
    if (!profileId) return;
    if (profileId !== this._draft?.profile_id && this._loadedProfile && JSON.stringify(this._draft) !== JSON.stringify(this._loadedProfile)
        && !window.confirm("Discard your unsaved profile changes and edit this display?")) {
      this._render();
      return;
    }
    this._editorDisplayId = displayId;
    this._previewTheme = null;
    this._activeWorkspace = "screens";
    if (profileId !== this._draft?.profile_id) this._selectProfile(profileId);
    else this._render();
  }

  _panelPreviewContent(section, screen, theme) {
    if (screen.composition === "radial_command_overview" && section.slot === "reactor") {
      if (theme.split("__")[0] === "santa_claus") return `<span aria-hidden="true" style="font-size:2.5rem">🎅</span><strong>Santa Claus</strong><small>${theme.endsWith("__plain") ? "Plain background" : "North Pole"} · animated on display</small>`;
      if (theme.split("__")[0] === "pickle_rick") return `<img src="/biofects_butler_static/pickle-rick-picture.png" alt="Pickle Rick" style="height:80%;max-width:100%;object-fit:contain"><strong>Pickle Rick</strong><small>${PICKLE_RICK_BACKGROUNDS[theme.split("__")[1] || "plain"] || "Plain green"} · animated on display</small>`;
      if (theme.split("__")[0] === "futurama_bender") return `<img src="/biofects_butler_static/bender-picture.png" alt="Bender" style="height:80%;max-width:100%;object-fit:contain"><strong>Bender</strong><small>${BENDER_BACKGROUNDS[theme.split("__")[1] || "plain"] || "Plain teal"} · animated on display</small>`;
      if (theme === "hal_9000") return `<svg viewBox="0 0 160 220" style="height:80%;max-width:100%" role="img" aria-label="HAL 9000 red lens"><rect x="10" y="5" width="140" height="210" rx="3" fill="#93969b"/><rect x="19" y="14" width="122" height="138" fill="#101115"/><text x="80" y="34" fill="#f2f0e9" font-size="12" text-anchor="middle">HAL 9000</text><circle cx="80" cy="91" r="45" fill="#55585d"/><circle cx="80" cy="91" r="39" fill="#150504"/><circle cx="80" cy="91" r="29" fill="#850d06"/><circle cx="80" cy="91" r="17" fill="#f3310c"/><circle cx="80" cy="91" r="7" fill="#ffce58"/><path d="M26 167H134 M26 176H134 M26 185H134 M26 194H134 M26 203H134" stroke="#292c30" stroke-width="4"/></svg><small>HAL 9000 · voice-reactive lens on display</small>`;
      if (SIMPSONS_CHARACTERS[theme.split("__")[0]]) return `<span class="preview-reactor-art" style="color:#ffd521" aria-hidden="true">◉</span><strong>${SIMPSONS_CHARACTERS[theme.split("__")[0]]}</strong><small>Blinking eyes · speaking animation on display</small>`;
      if (theme !== "companion") return `<span class="preview-reactor-art" aria-hidden="true">◉</span><small>Voice assistant</small>`;
      return `<svg class="preview-robot-art" viewBox="0 0 200 230" aria-label="Companion robot"><ellipse cx="100" cy="214" rx="48" ry="5" fill="none" stroke="#78edff"/><path d="M70 139 Q100 128 130 139 Q141 183 100 207 Q59 183 70 139" fill="#7f9fb3"/><rect x="76" y="146" width="48" height="31" rx="12" fill="#102332"/><circle cx="100" cy="161" r="11" fill="#78edff"/><rect x="49" y="151" width="17" height="39" rx="9" fill="#9ab8ca"/><rect x="134" y="151" width="17" height="39" rx="9" fill="#9ab8ca"/><rect x="30" y="25" width="140" height="113" rx="48" fill="#b5cbd7" stroke="#78edff"/><rect x="39" y="34" width="122" height="95" rx="40" fill="#071721"/><ellipse cx="75" cy="80" rx="12" ry="17" fill="#78edff"/><ellipse cx="125" cy="80" rx="12" ry="17" fill="#78edff"/><ellipse cx="77" cy="82" rx="6" ry="10" fill="#071721"/><ellipse cx="127" cy="82" rx="6" ry="10" fill="#071721"/><circle cx="72" cy="73" r="4" fill="white"/><circle cx="122" cy="73" r="4" fill="white"/><path d="M89 110 Q100 121 111 110" stroke="#78edff" fill="none" stroke-width="3"/><path d="M100 143 L84 136 L84 150 Z M100 143 L116 136 L116 150 Z" fill="#8e1931"/><rect x="97" y="139" width="6" height="8" rx="2" fill="#ac263e"/></svg>`;
    }
    const bindings = section.bindings || [];
    const cards = bindings.slice(0, 5).map((binding) => {
      const state = this._hass?.states?.[binding.target_id];
      const title = binding.name || state?.attributes?.friendly_name || binding.target_id;
      const details = (binding.display_attributes?.length ? binding.display_attributes.map((key) => `${label(key)}: ${state?.attributes?.[key] ?? "—"}`).join(" · ") : state?.state || "Unavailable");
      return `<span class="preview-content-card"><ha-icon icon="${escapeHtml(binding.icon || state?.attributes?.icon || this._defaultIcon(binding.target_id || ""))}"></ha-icon><span><b>${escapeHtml(title)}</b><small>${escapeHtml(details)}</small></span></span>`;
    }).join("");
    if (cards) return `<span class="preview-content-list">${cards}</span>${bindings.length > 5 ? `<small>+${bindings.length - 5} more cards · scroll on device</small>` : ""}`;
    const actions = (section.actions || []).filter((action) => action.type !== "navigate");
    if (actions.length) return `<span class="preview-content-list">${actions.slice(0, 4).map((action) => `<span class="preview-command"><ha-icon icon="${escapeHtml(action.icon || "mdi:play-circle-outline")}"></ha-icon>${escapeHtml(action.name || action.service || action.target_id || "Action")}</span>`).join("")}</span>`;
    if (section.type === "doorbell_visits") return "<small>Doorbell recordings and captions</small>";
    if (section.type === "events") return `<small>Upcoming calendar events</small>`;
    if (section.type === "media") return `<small>Media player information</small>`;
    return `<small>Add cards to this panel</small>`;
  }

  _layoutPreviewTheme() {
    const available = DISPLAY_THEMES;
    if (available.includes(this._previewTheme)) return this._previewTheme;
    const selectedTheme = this._snapshot?.display_themes?.[this._editorDisplay()?.display_id];
    if (available.includes(selectedTheme)) return selectedTheme;
    const profileId = this._draft?.profile_id || this._selectedId;
    const assignedThemes = Object.entries(this._snapshot?.assignments || {})
      .filter(([, assigned]) => assigned === profileId)
      .map(([displayId]) => this._snapshot?.display_themes?.[displayId]);
    return assignedThemes.find((theme) => available.includes(theme)) || "butler_neon";
  }

  _layoutPreview(screen, screenIndex, activeSection) {
    if (screen.composition === "freeform_grid") return this._gridDesigner(screen, screenIndex, activeSection);
    const previewTheme = this._layoutPreviewTheme();
    const arrangement = screen.command_layout && screen.command_layout !== "theme_default" ? screen.command_layout : "orbital";
    const mediaWeight = screen.sections.find((section) => section.slot === "media")?.panel_height === "full_height" ? 1 : .46;
    const eventsWeight = screen.sections.find((section) => section.slot === "events")?.panel_height === "full_height" ? 1 : .46;
    const previewStyle = arrangement === "companion" ? `style="grid-template-rows:${mediaWeight}fr ${eventsWeight}fr 32px"` : "";
    const draggable = screen.screen_id !== "home" || screen.composition !== "radial_command_overview";
    const previewPanels = screen.sections.filter((section) => !(arrangement === "companion" && ["left_menu", "right_menu"].includes(section.slot))).map((section, index) => {
      const span = screen.composition === "freeform_grid"
        ? `style="grid-column:span ${Number(section.column_span || 2)};grid-row:span ${Number(section.row_span || 1)}"`
        : "";
      const title = section.title || this._slotLabel(section.slot, screen);
      const size = screen.composition === "freeform_grid"
        ? `${Number(section.column_span || 2)} columns · ${Number(section.row_span || 1)} rows`
        : `${section.bindings?.length || 0} cards`;
      const dragAttributes = draggable
        ? `draggable="true" data-panel-drag data-panel-id="${escapeHtml(section.section_id)}" data-panel-screen="${screenIndex}" data-drop-panel="${escapeHtml(section.section_id)}"`
        : "";
      return `<button class="preview-slot slot-${escapeHtml(section.slot)} ${section === activeSection ? "selected" : ""}" ${dragAttributes} data-action="select-panel" data-panel-slot="${escapeHtml(section.slot)}" ${span}><span class="preview-panel-title">${escapeHtml(title)}</span>${this._panelPreviewContent(section, screen, previewTheme)}</button>`;
    }).join("");
    const hint = draggable ? "Drag panels to swap positions. Select one below to edit it." : "Select a panel below to edit it, or arrange pages in the side panels.";
    return `<section class="layout-preview"><div class="panel-picker-heading"><strong>3 · SELECT A PANEL TO EDIT</strong><small>${hint}</small></div><div class="preview-stage interactive-preview ${screen.composition} arrangement-${arrangement}" ${previewStyle}>${previewPanels || `<div class="empty-panels">Add a panel to see your layout</div>`}${arrangement === "companion" ? `<span class="preview-navigation">${(this._draft?.screens || []).map((page) => `<span>${escapeHtml(page.title)}</span>`).join("")}<span>System</span></span>` : ""}</div><small class="preview-caption">Layout and configured content preview. Android controls, scrolling and animation are rendered on the device.</small></section>`;
  }

  _slotLabel(slot, screen) {
    if (screen.screen_id === "home" && slot === "events") return "Upcoming Events";
    return SLOT_LABELS[slot] || label(slot);
  }

  _sectionEditor(section, screen, screenIndex, sectionIndex) {
    if (screen.screen_id === "home" && ["left_menu", "right_menu"].includes(section.slot) && section.type === "orbital_menu") {
      return this._homeSidebarEditor(section, screenIndex, sectionIndex);
    }
    if (section.type === "quick_commands") return this._quickCommandsEditor(section, screen, screenIndex, sectionIndex);
    if (section.type === "form") return this._formEditor(section, screen, screenIndex, sectionIndex);
    if (section.type === "calendar_form") return this._calendarFormEditor(section, screen, screenIndex, sectionIndex);
    if (section.type === "recipe_browser") return this._recipeBrowserEditor(section, screen, screenIndex, sectionIndex);
    if (section.type === "weather") return this._weatherEditor(section, screen, screenIndex, sectionIndex);
    const entityDomain = screen.screen_id === "home" && section.slot === "media" ? "media_player"
      : screen.screen_id === "home" && section.slot === "events" ? "calendar" : null;
    const entityCards = (section.bindings || []).map((binding, bindingIndex) =>
      binding.kind === "entity" && (!entityDomain || binding.target_id.startsWith(`${entityDomain}.`)) ? this._bindingCard(binding, section, screenIndex, sectionIndex, bindingIndex) : "",
    ).join("");
    const profilePages = screen.screen_id === this._draft.default_screen_id
      ? this._draft.screens.filter((candidate) => candidate.screen_id !== this._draft.default_screen_id)
      : [];
    const menuPages = section.slot === "left_menu"
      ? profilePages.filter((_, index) => index % 2 === 0)
      : section.slot === "right_menu"
        ? profilePages.filter((_, index) => index % 2 === 1)
        : [];
    const pageCards = menuPages.map((page) => `<button class="page-link-card" data-action="select-screen" data-screen-id="${escapeHtml(page.screen_id)}"><ha-icon icon="mdi:view-dashboard-outline"></ha-icon><span><strong>${escapeHtml(page.title)}</strong><small>PROFILE PAGE</small></span><em>OPEN</em></button>`).join("");
    const cards = `${pageCards}${entityCards}`;
    const defaultHeading = this._slotLabel(section.slot, screen);
    const headingEditor = `<label><span>${escapeHtml(defaultHeading)}</span><input data-section-heading data-screen="${screenIndex}" data-section="${sectionIndex}" value="${escapeHtml(section.title || "")}" placeholder="${escapeHtml(defaultHeading)}" maxlength="80" aria-label="${escapeHtml(defaultHeading)} heading"></label><label><span>PANEL TYPE</span><select data-section-type data-screen="${screenIndex}" data-section="${sectionIndex}">${SECTION_TYPES.map((type) => `<option value="${type}" ${section.type === type ? "selected" : ""}>${label(type)}</option>`).join("")}</select></label>`;
    const calendarViewEditor = section.type === "events"
      ? `<label><span>INITIAL VIEW</span><select data-screen="${screenIndex}" data-section="${sectionIndex}" data-field="initial_view"><option value="month" ${section.initial_view === "month" ? "selected" : ""}>Month + Day Agenda</option><option value="dayGridMonth" ${(section.initial_view || "dayGridMonth") === "dayGridMonth" ? "selected" : ""}>Upcoming events</option><option value="listWeek" ${section.initial_view === "listWeek" ? "selected" : ""}>Week List</option></select></label>`
      : "";
    return `
      <div class="section-block slot-${section.slot} ${section.panel_height === "full_height" ? "panel-full-height" : ""}" data-drop-screen="${screenIndex}" data-drop-section="${sectionIndex}">
        <div class="slot-heading">${headingEditor}${this._panelControls(screenIndex, sectionIndex, section, screen.sections.length)}<button class="region-add" title="Add card" data-action="open-entity-picker" data-screen="${screenIndex}" data-section="${sectionIndex}" ${entityDomain ? `data-entity-domain="${entityDomain}"` : ""}>+</button></div>
        ${calendarViewEditor}
        ${this._listDetailSettings(section, screenIndex, sectionIndex)}
        ${this._popupSettings(section, screenIndex, sectionIndex)}
        <div class="entity-canvas">${cards || `<button class="drop-empty" data-action="open-entity-picker" data-screen="${screenIndex}" data-section="${sectionIndex}" ${entityDomain ? `data-entity-domain="${entityDomain}"` : ""}><ha-icon icon="mdi:plus-circle-outline"></ha-icon><span>Add card</span></button>`}</div>
      </div>`;
  }

  _panelTransfer(screenIndex, sectionIndex) {
    const current = editingLayout(this, screenIndex);
    const destinations = this._draft.screens.flatMap((page, index) =>
      [page, ...(page.views || [])].filter((view) => view !== current && view.composition === "freeform_grid" && view.sections.length < 20)
        .map((view) => ({index, view, title: view === page ? page.title : `${page.title} / ${view.title}`}))
    );
    if (!destinations.length) return "";
    const options = destinations.map(({index, view, title}) =>
      `<option value="${index}:${escapeHtml(view.screen_id)}">${escapeHtml(title)}</option>`
    ).join("");
    return `<details data-panel-transfer><summary>Move or copy to another page or view</summary>
      <label>Destination<select>${options}</select></label>
      <button data-action="copy-panel-to-view" data-screen="${screenIndex}" data-section="${sectionIndex}">Copy panel</button>
      <button data-action="move-panel-to-view" data-screen="${screenIndex}" data-section="${sectionIndex}">Move panel</button>
    </details>`;
  }

  _transferPanel(from, sectionIndex, destination, move) {
    const section = from?.sections[sectionIndex];
    if (!section || !destination || destination === from || destination.composition !== "freeform_grid" || destination.sections.length >= 20) return;
    const copy = move ? section : clone(section);
    let index = 1;
    while (destination.sections.some((item) => item.slot === `panel_${index}`)) index++;
    copy.slot = `panel_${index}`;
    if (!move || destination.sections.some((item) => item.section_id === copy.section_id)) copy.section_id = `panel_${crypto.randomUUID().replaceAll("-", "")}`;
    delete copy.grid_column;
    delete copy.grid_row;
    if (copy.responsive) {
      for (const layout of Object.values(copy.responsive)) {
        delete layout.grid_column;
        delete layout.grid_row;
      }
    }
    if (move) from.sections.splice(sectionIndex, 1);
    destination.sections.push(copy);
    this._message = move ? "Panel moved in the draft." : "Panel copied to the destination.";
    this._activeSectionSlot = move ? null : section.slot;
    this._canvasCard = null;
  }

  _responsiveSettings(section, screen, screenIndex, sectionIndex) {
    const viewport = this._gridViewport;
    if (screen.composition !== "freeform_grid" || !["phone", "tablet"].includes(viewport)) return "";
    const dimensions = [["grid_row", "Row", 0, 40], ["row_span", "Rows tall", 1, 8]];
    if (viewport === "tablet") dimensions.push(["grid_column", "Column", 0, 6], ["column_span", "Columns wide", 1, 6]);
    return `<strong>${label(viewport)} layout</strong>${dimensions.map(([field, title, min, max]) =>
      `<label>${title}<input type="number" min="${min}" max="${max}" data-responsive-field="${field}" data-viewport="${viewport}" data-screen="${screenIndex}" data-section="${sectionIndex}" value="${section.responsive?.[viewport]?.[field] ?? ""}" placeholder="Automatic"></label>`
    ).join("")}`;
  }

  _listDetailSettings(section, screenIndex, sectionIndex) {
    if (section.type !== "list_detail") return "";
    const location = `data-screen="${screenIndex}" data-section="${sectionIndex}"`;
    const fields = {
      attribute: "List attribute or API response key", title: "Title field",
      subtitle: "Subtitle field", detail: "Detail field",
      api_path: "Home Assistant API path", video_path: "Video API path with {id}",
    };
    const inputs = Object.entries(fields).map(([field, name]) =>
      `<label><span>${name}</span><input data-list-field="${field}" ${location} maxlength="160" value="${escapeHtml(section.list_detail?.[field] || "")}"></label>`
    ).join("");
    const actions = (section.actions || []).map((action, index) => {
      const actionLocation = `${location} data-action-index="${index}"`;
      return `<div class="quick-command-row">
        <label>Button name<input ${actionLocation} data-action-field="name" value="${escapeHtml(action.name || "")}"></label>
        <label>Service or script<input ${actionLocation} data-action-service-call value="${escapeHtml([action.domain, action.service].filter(Boolean).join("."))}"></label>
        <label>Target entity<input ${actionLocation} data-action-field="target_id" value="${escapeHtml(action.target_id || "")}"></label>
        <label>Service data (JSON)<input ${actionLocation} data-action-json value="${escapeHtml(action.data ? JSON.stringify(action.data) : "")}" placeholder='{"id":"{{ id }}"}'></label>
        <button data-action="remove-section-action" ${location} data-index="${index}">Remove action</button>
      </div>`;
    }).join("");
    return `${inputs}<p>Bind a source entity or enter a Home Assistant API path. Use {{ field }} in service data to pass a value from the selected item.</p>${actions}<button data-action="add-section-action" ${location}>Add detail action</button>`;
  }

  _weatherEditor(section, screen, screenIndex, sectionIndex) {
    const location = `data-screen="${screenIndex}" data-section="${sectionIndex}"`;
    const weatherEntities = Object.values(this._hass?.states || {})
      .filter((state) => state.entity_id.startsWith("weather."))
      .sort((left, right) => (left.attributes.friendly_name || left.entity_id).localeCompare(right.attributes.friendly_name || right.entity_id));
    const selected = (section.bindings || []).find((binding) => binding.role === "weather_source")
      || (section.bindings || []).find((binding) => binding.target_id?.startsWith("weather."));
    const selectedId = selected?.target_id || "";
    const features = Number(this._hass?.states?.[selectedId]?.attributes?.supported_features || 0);
    const supported = [
      ["daily", "Daily", 1],
      ["hourly", "Hourly", 2],
      ["twice_daily", "Twice Daily", 4],
    ].filter(([, , flag]) => features === 0 || (features & flag));
    if (!supported.some(([value]) => value === (section.forecast_type || "daily"))) {
      section.forecast_type = supported[0]?.[0] || "daily";
    }
    return `<div class="section-block slot-${section.slot} ${section.panel_height === "full_height" ? "panel-full-height" : ""}">
      <div class="slot-heading"><label><span>${escapeHtml(this._slotLabel(section.slot, screen))}</span><input data-section-heading ${location} value="${escapeHtml(section.title || "")}" placeholder="Weather"></label><label><span>PANEL TYPE</span><select data-section-type ${location}>${SECTION_TYPES.map((type) => `<option value="${type}" ${section.type === type ? "selected" : ""}>${label(type)}</option>`).join("")}</select></label>${this._panelControls(screenIndex, sectionIndex, section, screen.sections.length)}</div>
      <div class="form-config-grid">
        <label><span>WEATHER PROVIDER</span><select data-weather-entity ${location}><option value="">Select a Home Assistant weather entity</option>${weatherEntities.map((state) => `<option value="${escapeHtml(state.entity_id)}" ${state.entity_id === selectedId ? "selected" : ""}>${escapeHtml(state.attributes.friendly_name || state.entity_id)}</option>`).join("")}</select></label>
        <label><span>FORECAST</span><select data-weather-forecast ${location} ${selectedId ? "" : "disabled"}>${supported.map(([value, name]) => `<option value="${value}" ${(section.forecast_type || "daily") === value ? "selected" : ""}>${name}</option>`).join("")}</select></label>
      </div>
      ${this._popupSettings(section, screenIndex, sectionIndex)}
      <div class="entity-canvas">${selected ? this._bindingCard(selected, section, screenIndex, sectionIndex, section.bindings.indexOf(selected)) : `<div class="drop-empty"><ha-icon icon="mdi:weather-partly-cloudy"></ha-icon><span>Select a weather provider above</span></div>`}</div>
    </div>`;
  }

  _quickCommandsEditor(section, screen, screenIndex, sectionIndex) {
    const commands = (section.actions || []).map((action, actionIndex) => {
      const location = `data-screen="${screenIndex}" data-section="${sectionIndex}" data-action-index="${actionIndex}"`;
      const behavior = action.type === "toggle" ? "toggle" : "call_service";
      const behaviorFields = behavior === "toggle"
        ? `<label class="command-entity"><span>ENTITY</span><div data-action-entity-selector="${screenIndex}-${sectionIndex}-${actionIndex}"></div></label>`
        : `<label><span>SERVICE OR SCRIPT</span><input ${location} data-action-service-call value="${escapeHtml([action.domain, action.service].filter(Boolean).join("."))}" placeholder="script.dinner_time"></label><label><span>OPTIONAL TARGET ENTITY</span><input ${location} data-action-field="target_id" value="${escapeHtml(action.target_id || "")}" placeholder="Leave empty for direct script calls"></label><label class="command-data"><span>OPTIONAL SERVICE DATA (JSON)</span><input ${location} data-action-json value="${escapeHtml(action.data ? JSON.stringify(action.data) : "")}" placeholder='{"brightness_pct":50}'></label>`;
      return `<div class="quick-command-row">
        <label><span>BEHAVIOR</span><select ${location} data-action-field="type"><option value="call_service" ${behavior === "call_service" ? "selected" : ""}>Call Service or Script</option><option value="toggle" ${behavior === "toggle" ? "selected" : ""}>Toggle Entity</option></select></label>
        <label><span>BUTTON NAME</span><input ${location} data-action-field="name" value="${escapeHtml(action.name || "")}" placeholder="Dinner Time"></label>
        <label><span>ICON</span><input ${location} data-action-field="icon" list="mdi-icon-options" autocomplete="off" value="${escapeHtml(action.icon || "mdi:gesture-tap-button")}" placeholder="mdi:food"></label>
        <label><span>ICON HEIGHT</span><input ${location} data-action-field="icon_height" type="number" min="24" max="120" value="${Number(action.icon_height || 48)}"></label>
        ${behaviorFields}
        <button class="icon danger" title="Remove command" data-action="remove-section-action" data-screen="${screenIndex}" data-section="${sectionIndex}" data-index="${actionIndex}">×</button>
      </div>`;
    }).join("");
    return `<div class="section-block slot-${section.slot} ${section.panel_height === "full_height" ? "panel-full-height" : ""}">
      <div class="slot-heading"><label><span>${escapeHtml(this._slotLabel(section.slot, screen))}</span><input data-section-heading data-screen="${screenIndex}" data-section="${sectionIndex}" value="${escapeHtml(section.title || "")}" placeholder="Quick Commands"></label><label><span>PANEL TYPE</span><select data-section-type data-screen="${screenIndex}" data-section="${sectionIndex}">${SECTION_TYPES.map((type) => `<option value="${type}" ${section.type === type ? "selected" : ""}>${label(type)}</option>`).join("")}</select></label>${this._panelControls(screenIndex, sectionIndex, section, screen.sections.length)}</div>
      <details class="quick-command-panel" data-quick-command-panel data-storage-key="${escapeHtml(this._quickCommandStorageKey(screen, section))}" ${this._quickCommandPanelOpen(screen, section) ? "open" : ""}>
        <summary><span>COMMAND BUTTONS</span><small>Expand or collapse</small></summary>
        <div class="quick-command-list">${commands || `<div class="drop-empty">No command buttons configured.</div>`}</div>
        <button class="quick-command-add" data-action="add-quick-command" data-screen="${screenIndex}" data-section="${sectionIndex}"><ha-icon icon="mdi:plus"></ha-icon>Add Command Button</button>
      </details>
    </div>`;
  }

  _formEditor(section, screen, screenIndex, sectionIndex) {
    const location = `data-screen="${screenIndex}" data-section="${sectionIndex}"`;
    const fields = (section.bindings || []).map((binding, bindingIndex) => this._bindingCard(binding, section, screenIndex, sectionIndex, bindingIndex)).join("");
    const action = section.actions?.find((item) => item.role === "form_submit");
    const runnable = Object.values(this._hass?.states || {})
      .filter((state) => state.entity_id.startsWith("script.") || state.entity_id.startsWith("automation."))
      .sort((left, right) => (left.attributes?.friendly_name || left.entity_id).localeCompare(right.attributes?.friendly_name || right.entity_id));
    const scripts = runnable.filter((entity) => entity.entity_id.startsWith("script."));
    const automations = runnable.filter((entity) => entity.entity_id.startsWith("automation."));
    const draftFields = (section.form_fields || []).map((field, index) => {
      const fieldLocation = `${location} data-form-field-index="${index}"`;
      const text = (key, label, value = field[key] || "") => `<label><span>${label}</span><input ${fieldLocation} data-form-field="${key}" value="${escapeHtml(value)}"></label>`;
      return `<div class="quick-command-row">
        ${text("label", "Label")}${text("key", "Field key")}
        <label><span>Type</span><select ${fieldLocation} data-form-field="kind">${["text","multiline","number","toggle","select","date","time","datetime"].map((kind) => `<option ${field.kind === kind ? "selected" : ""}>${kind}</option>`).join("")}</select></label>
        ${text("source", "Optional helper entity")}${text("default", "Default value")}
        ${field.kind === "select" ? text("options", "Choices separated by commas", (field.options || []).join(", ")) : ""}
        ${field.kind === "number" ? `<label>Minimum<input type="number" step="any" ${fieldLocation} data-form-field="minimum" value="${field.minimum ?? ""}"></label><label>Maximum<input type="number" step="any" ${fieldLocation} data-form-field="maximum" value="${field.maximum ?? ""}"></label>` : ""}
        <label><input type="checkbox" ${fieldLocation} data-form-field="required" ${field.required ? "checked" : ""}> Required</label>
        <button data-action="remove-input-field" ${location} data-index="${index}">Remove field</button>
      </div>`;
    }).join("");
    const runnableOptions = (entities) => entities.map((entity) => `<option value="${escapeHtml(entity.entity_id)}" ${entity.entity_id === (action?.target_id || `${action?.domain}.${action?.service}`) ? "selected" : ""}>${escapeHtml(entity.attributes?.friendly_name || entity.entity_id)}</option>`).join("");
    return `<div class="section-block slot-${section.slot}">
      <div class="slot-heading"><label><span>FORM TITLE</span><input data-section-heading ${location} value="${escapeHtml(section.title || "Form")}" placeholder="Form"></label><label><span>PANEL TYPE</span><select data-section-type ${location}>${SECTION_TYPES.map((type) => `<option value="${type}" ${section.type === type ? "selected" : ""}>${label(type)}</option>`).join("")}</select></label>${this._panelControls(screenIndex, sectionIndex, section, screen.sections.length)}<button class="region-add" title="Add field" data-action="open-entity-picker" ${location}>+</button></div>
      <div class="form-builder-action"><strong>Fields sent on submit</strong>${draftFields}
        <button data-action="add-input-field" ${location}>Add form field</button>
        ${draftFields ? `<label>After successful submission<select data-field="form_success" ${location}><option value="keep">Keep values</option><option value="clear" ${section.form_success === "clear" ? "selected" : ""}>Reset to defaults</option></select></label><label>Open page after success<select data-field="form_destination" ${location}><option value="">Stay here</option>${this._draft.screens.map((page) => `<option value="${escapeHtml(page.screen_id)}" ${section.form_destination === page.screen_id ? "selected" : ""}>${escapeHtml(page.title)}</option>`).join("")}</select></label>` : ""}
      </div>
      <div class="form-builder-help"><strong>1. Choose helper fields</strong><span>Add helpers such as input_text, input_select, input_boolean, or input_number. Save text, number, and date fields; selectors and switches update immediately.</span><a href="/config/helpers">Create or manage helpers in Home Assistant</a></div>
      <div class="entity-canvas">${fields || `<button class="drop-empty" data-action="open-entity-picker" ${location}><ha-icon icon="mdi:plus-circle-outline"></ha-icon><span>Add a helper field</span></button>`}</div>
      <div class="form-builder-action"><strong>2. Choose what happens on submit</strong><label><span>SUBMIT SCRIPT OR AUTOMATION</span><select data-form-target ${location}><option value="">Choose a script or automation</option>${scripts.length ? `<optgroup label="Scripts">${runnableOptions(scripts)}</optgroup>` : ""}${automations.length ? `<optgroup label="Automations">${runnableOptions(automations)}</optgroup>` : ""}</select></label>${runnable.length ? "" : `<p>No scripts or automations found. <a href="/config/script">Create one in Home Assistant</a>, then reopen this editor.</p>`}<label><span>BUTTON LABEL</span><input data-form-action-name ${location} value="${escapeHtml(action?.name || "Submit")}" maxlength="100" ${action ? "" : "disabled"}></label>${draftFields ? `<label><span>Service or script</span><input data-action-index="${Math.max(0, (section.actions || []).indexOf(action))}" data-action-service-call ${location} value="${escapeHtml([action?.domain, action?.service].filter(Boolean).join("."))}" placeholder="script.my_script"></label><label><span>Service data (JSON)</span><input data-action-index="${Math.max(0, (section.actions || []).indexOf(action))}" data-action-json ${location} value="${escapeHtml(action?.data ? JSON.stringify(action.data) : "")}" placeholder='{"name":"{{ name }}"}'></label>` : "<p>Helper values are saved in Home Assistant before submitting.</p>"}</div>
    </div>`;
  }

  _quickCommandStorageKey(screen, section) {
    return `biofects-butler:quick-commands:${this._draft?.profile_id || "draft"}:${screen.screen_id}:${section.section_id}`;
  }

  _quickCommandPanelOpen(screen, section) {
    try {
      return localStorage.getItem(this._quickCommandStorageKey(screen, section)) !== "collapsed";
    } catch (_) {
      return true;
    }
  }

  _wireQuickCommandPanels() {
    this.shadowRoot.querySelectorAll("[data-quick-command-panel]").forEach((panel) => {
      panel.addEventListener("toggle", () => {
        try {
          localStorage.setItem(panel.dataset.storageKey, panel.open ? "expanded" : "collapsed");
        } catch (_) {
          // Storage can be unavailable in hardened browser contexts.
        }
      });
    });
  }

  _calendarFormEditor(section, screen, screenIndex, sectionIndex) {
    const location = `data-screen="${screenIndex}" data-section="${sectionIndex}"`;
    const bindings = (section.bindings || []).map((binding, bindingIndex) => this._bindingCard(binding, section, screenIndex, sectionIndex, bindingIndex)).join("");
    const actions = (section.actions || []).map((action, actionIndex) => this._actionEditor(action, screenIndex, sectionIndex, actionIndex)).join("");
    return `<div class="section-block slot-${section.slot} panel-full-height">
      <div class="slot-heading"><label><span>FORM TITLE</span><input data-section-heading ${location} value="${escapeHtml(section.title || "Calendar Form")}"></label><label><span>PANEL TYPE</span><select data-section-type ${location}>${SECTION_TYPES.map((type) => `<option value="${type}" ${section.type === type ? "selected" : ""}>${label(type)}</option>`).join("")}</select></label>${this._panelControls(screenIndex, sectionIndex, section, screen.sections.length)}<button class="region-add" title="Add form field" data-action="open-entity-picker" ${location}>+</button></div>
      ${this._popupSettings(section, screenIndex, sectionIndex, true)}
      <strong class="config-heading">FORM FIELDS</strong><div class="entity-canvas">${bindings || `<div class="drop-empty">Add entities, then assign their HUD roles to define the fields.</div>`}</div>
      <strong class="config-heading">FORM ACTIONS</strong><div class="action-list">${actions || `<div class="drop-empty">Add a submit or reset action.</div>`}</div>
      <button class="quick-command-add" data-action="add-form-action" ${location}><ha-icon icon="mdi:plus"></ha-icon>Add Form Action</button>
    </div>`;
  }

  _recipeBrowserEditor(section, screen, screenIndex, sectionIndex) {
    const location = `data-screen="${screenIndex}" data-section="${sectionIndex}"`;
    const fields = [
      ["recipe_results", "SEARCH RESULTS", "sensor", "sensor.recipe_search_results"],
      ["recipe_search", "SEARCH QUERY", "input_text", "input_text.recipe_search_query"],
      ["recipe_selected", "SELECTED RECIPE ID", "input_text", "input_text.recipe_selected_id"],
      ["recipe_detail", "RECIPE DETAILS", "sensor", "sensor.selected_recipe"],
    ];
    return `<div class="section-block slot-${section.slot} panel-full-height">
      <div class="slot-heading"><label><span>RECIPE PAGE TITLE</span><input data-section-heading ${location} value="${escapeHtml(section.title || "Recipes")}"></label><label><span>PANEL TYPE</span><select data-section-type ${location}>${SECTION_TYPES.map((type) => `<option value="${type}" ${section.type === type ? "selected" : ""}>${label(type)}</option>`).join("")}</select></label>${this._panelControls(screenIndex, sectionIndex, section, screen.sections.length)}</div>
      <div class="form-config-grid recipe-config-grid">
        ${fields.map(([role, title, domain, placeholder]) => `<div class="recipe-config-field"><div class="recipe-field-heading"><span>${title}</span><button title="Convert Lovelace YAML" data-action="open-panel-yaml" ${location}><ha-icon icon="mdi:code-braces"></ha-icon>YAML</button></div><div data-recipe-entity-selector="${screenIndex}-${sectionIndex}-${role}" data-entity-domain="${domain}" data-placeholder="${placeholder}"></div></div>`).join("")}
        <label class="recipe-config-field"><span class="recipe-field-heading"><span>DEFAULT IMAGE</span><button type="button" title="Convert Lovelace YAML" data-action="open-panel-yaml" ${location}><ha-icon icon="mdi:code-braces"></ha-icon>YAML</button></span><input ${location} data-field="default_image" value="${escapeHtml(section.default_image || "/local/images/recipe-default.jpg")}" placeholder="/local/images/recipe-default.jpg"></label>
      </div>
      <div class="home-mode-note"><ha-icon icon="mdi:food"></ha-icon><span><strong>Native recipe page</strong><small>Search, browse results, select a recipe, and read ingredients and instructions directly in Butler.</small></span></div>
    </div>`;
  }

  _popupSettings(section, screenIndex, sectionIndex, expanded = false) {
    const location = `data-screen="${screenIndex}" data-section="${sectionIndex}"`;
    const fields = `<div class="form-config-grid"><label><span>POPUP STYLE</span><select ${location} data-field="popup_style"><option value="standard" ${(section.popup_style || "standard") === "standard" ? "selected" : ""}>Standard</option><option value="projector" ${section.popup_style === "projector" ? "selected" : ""}>Projector</option></select></label><label><span>WIDTH %</span><input type="number" min="30" max="100" ${location} data-field="popup_width" value="${Number(section.popup_width || 58)}"></label><label><span>MAX WIDTH</span><input type="number" min="320" max="1600" ${location} data-field="popup_max_width" value="${Number(section.popup_max_width || 720)}"></label><label><span>MAX HEIGHT</span><input type="number" min="240" max="1200" ${location} data-field="popup_max_height" value="${Number(section.popup_max_height || 580)}"></label><label><span>CONTENT SCALE %</span><input type="number" min="60" max="140" ${location} data-field="content_scale" value="${Number(section.content_scale || 100)}"></label><label><span>PROJECTION COLOR</span><input type="color" ${location} data-field="projection_color" value="${escapeHtml(section.projection_color || "#16d9ff")}"></label><label><span>LIGHT ORIGIN %</span><input type="number" min="0" max="100" ${location} data-field="projection_origin" value="${Number(section.projection_origin ?? 12)}"></label><label><span>LIGHT STRENGTH %</span><input type="number" min="0" max="100" ${location} data-field="projection_strength" value="${Number(section.projection_strength ?? 13)}"></label></div>`;
    return expanded ? fields : `<details class="popup-settings"><summary>Popup presentation</summary>${fields}</details>`;
  }

  _panelControls(screenIndex, sectionIndex, section, panelCount) {
    const fullHeight = section.panel_height === "full_height";
    return `<div class="panel-controls"><button class="icon" title="Move panel earlier" data-action="move-section" data-screen="${screenIndex}" data-index="${sectionIndex}" data-direction="-1" ${sectionIndex === 0 ? "disabled" : ""}><ha-icon icon="mdi:chevron-left"></ha-icon></button><button class="icon" title="Move panel later" data-action="move-section" data-screen="${screenIndex}" data-index="${sectionIndex}" data-direction="1" ${sectionIndex === panelCount - 1 ? "disabled" : ""}><ha-icon icon="mdi:chevron-right"></ha-icon></button><button class="panel-height" title="Paste Lovelace YAML" data-action="open-panel-yaml" data-screen="${screenIndex}" data-section="${sectionIndex}"><ha-icon icon="mdi:code-braces"></ha-icon>YAML</button><button class="panel-height ${fullHeight ? "selected" : ""}" title="${fullHeight ? "Use standard panel height" : "Make panel full height"}" data-action="toggle-panel-height" data-screen="${screenIndex}" data-section="${sectionIndex}"><ha-icon icon="${fullHeight ? "mdi:arrow-collapse-vertical" : "mdi:arrow-expand-vertical"}"></ha-icon>${fullHeight ? "Full Height" : "Standard"}</button><button class="icon danger" title="Remove panel and its cards" data-action="remove-section" data-screen="${screenIndex}" data-index="${sectionIndex}"><ha-icon icon="mdi:delete-outline"></ha-icon></button></div>`;
  }

  async _applyPanelYaml(screenIndex, sectionIndex) {
    const source = this.shadowRoot.querySelector("[data-panel-yaml]")?.value || "";
    if (!source.trim()) {
      this._message = "Paste Lovelace YAML before converting.";
      this._render();
      return;
    }
    try {
      const result = await this._hass.callWS({ type: "biofects_butler/convert_lovelace_yaml", yaml: source });
      const converted = result.panel;
      const screen = editingLayout(this, screenIndex);
      const current = screen.sections[sectionIndex];
      if (converted.full_page && screen.sections.length > 1
        && !confirm("This YAML requests full width. Converting this screen to Full Page removes its other panels. Continue?")) return;
      const hasConfiguration = Boolean(current.title || current.bindings?.length || current.actions?.length);
      if (hasConfiguration && !confirm("Replace this panel's current cards and actions with the converted YAML?")) return;
      const slot = converted.full_page ? "full_page" : current.slot;
      const replacement = {
        ...current,
        type: converted.type,
        slot,
        title: converted.title,
        bindings: converted.bindings,
        actions: converted.actions || [],
        default_image: converted.default_image,
        panel_height: "full_height",
      };
      if (converted.full_page) {
        screen.composition = "full_page";
        screen.sections = [replacement];
      } else {
        screen.sections[sectionIndex] = replacement;
      }
      this._activeSectionSlot = slot;
      this._editorDialog = null;
      this._message = `${label(converted.type)} YAML converted. Save the profile to apply it.`;
    } catch (error) {
      this._message = error?.message || "The pasted YAML could not be converted.";
    }
    this._render();
  }

  _homeSidebarEditor(section, screenIndex, sectionIndex) {
    const screen = editingLayout(this, screenIndex);
    const pages = this._draft.screens.filter((screen) => screen.screen_id !== "home");
    const entries = (section.actions || []).map((action, actionIndex) => ({ action, actionIndex }))
      .filter(({ action }) => action.type === "navigate")
      .slice(0, 5);
    const destinationSlot = section.slot === "left_menu" ? "right_menu" : "left_menu";
    const rows = entries.map(({ action, actionIndex }, position) => `
      <div class="sidebar-blueprint-row">
        <span class="sidebar-position">${position + 1}</span>
        <select data-screen="${screenIndex}" data-section="${sectionIndex}" data-action-index="${actionIndex}" data-action-field="target_id">
          ${pages.map((page) => `<option value="${escapeHtml(page.screen_id)}" ${page.screen_id === action.target_id ? "selected" : ""}>${escapeHtml(page.title)}</option>`).join("")}
        </select>
        <button class="icon" title="Move up" data-action="move-sidebar-item" data-screen="${screenIndex}" data-section="${sectionIndex}" data-index="${actionIndex}" data-direction="-1" ${position === 0 ? "disabled" : ""}>↑</button>
        <button class="icon" title="Move down" data-action="move-sidebar-item" data-screen="${screenIndex}" data-section="${sectionIndex}" data-index="${actionIndex}" data-direction="1" ${position === entries.length - 1 ? "disabled" : ""}>↓</button>
        <button class="icon" title="Move to ${label(destinationSlot)}" data-action="move-sidebar-across" data-screen="${screenIndex}" data-section="${sectionIndex}" data-index="${actionIndex}" data-destination="${destinationSlot}">${section.slot === "left_menu" ? "→" : "←"}</button>
        <button class="icon danger" title="Remove sidebar item" data-action="remove-sidebar-item" data-screen="${screenIndex}" data-section="${sectionIndex}" data-index="${actionIndex}">×</button>
      </div>`).join("");
    return `
      <div class="section-block slot-${section.slot} home-sidebar-blueprint ${section.panel_height === "full_height" ? "panel-full-height" : ""}">
        <div class="slot-heading"><label><span>${escapeHtml(SLOT_LABELS[section.slot])}</span><select data-section-type data-screen="${screenIndex}" data-section="${sectionIndex}">${SECTION_TYPES.map((type) => `<option value="${type}" ${section.type === type ? "selected" : ""}>${label(type)}</option>`).join("")}</select></label>${this._panelControls(screenIndex, sectionIndex, section, screen.sections.length)}<button class="region-add" title="Add page" data-action="add-sidebar-item" data-screen="${screenIndex}" data-section="${sectionIndex}" ${entries.length >= 5 || pages.length === 0 ? "disabled" : ""}>+</button></div>
        <div class="sidebar-blueprint-list">${rows || `<div class="sidebar-blueprint-empty">No pages assigned to this sidebar</div>`}</div>
      </div>`;
  }

  _bindingCard(binding, section, screenIndex, sectionIndex, bindingIndex) {
    const state = this._hass?.states?.[binding.target_id];
    const name = binding.name || state?.attributes?.friendly_name || binding.target_id;
    const stateText = state ? `${state.state}${state.attributes?.unit_of_measurement ? ` ${state.attributes.unit_of_measurement}` : ""}` : "Unavailable";
    const icon = binding.icon || state?.attributes?.icon || this._defaultIcon(binding.target_id, state?.attributes?.device_class);
    const tapAction = (section.actions || []).find((action) => action.gesture === "tap" && ["more_info", "toggle", "activate"].includes(action.type) && action.target_id === binding.target_id);
    const attributeSummary = (binding.display_attributes || []).map((key) => label(key)).join(" · ");
    return `<div class="entity-card" draggable="true" data-binding-card data-screen="${screenIndex}" data-section="${sectionIndex}" data-binding="${bindingIndex}">
      <div class="drag-handle" title="Drag to reorder or move">⠿</div>
      <ha-icon icon="${escapeHtml(icon)}"></ha-icon>
      <div class="entity-copy"><strong>${escapeHtml(name)}</strong><small>${escapeHtml(stateText)}</small>${binding.group ? `<small class="attribute-summary">${escapeHtml(binding.group)} · ${binding.display_mode === "tile" ? "BUTTON" : "ROW"}</small>` : (binding.entity_ids || []).length > 1 ? `<small class="attribute-summary">${binding.entity_ids.length} ENTITIES</small>` : attributeSummary ? `<small class="attribute-summary">${escapeHtml(attributeSummary)}</small>` : ""}</div>
      <span class="tap-mode">${tapAction && tapAction.type !== "more_info" ? label(tapAction.type) : "TAP: CONTROLS"}</span>
      <button class="card-settings" title="Edit card" data-action="edit-binding" data-screen="${screenIndex}" data-section="${sectionIndex}" data-binding="${bindingIndex}"><ha-icon icon="mdi:cog-outline"></ha-icon></button>
    </div>`;
  }

  _renderEditorDialog() {
    const dialog = this._editorDialog;
    if (!dialog) return "";
    const section = editingLayout(this, dialog.screen).sections[dialog.section];
    if (dialog.type === "yaml") {
      return `<div class="editor-modal" data-action="close-editor-dialog"><div class="editor-modal-card yaml-import-card" data-dialog-card><header><div><p class="eyebrow">CONVERT LOVELACE</p><h2>Paste card YAML</h2></div><button data-action="close-editor-dialog" title="Close">×</button></header><p class="dialog-copy">Paste a standard Lovelace card, card stack, or entire view. Butler converts entities and supported tap actions into editable native configuration; it does not run custom card JavaScript.</p><textarea data-panel-yaml spellcheck="false" placeholder="type: entities&#10;title: Kitchen&#10;entities:&#10;  - light.kitchen&#10;  - sensor.kitchen_temperature"></textarea><div class="yaml-supported"><strong>SUPPORTED</strong><span>Standard entity-based cards, button actions, stacks, and custom:mealie-recipe-browser</span></div><div class="button-row"><button data-action="close-editor-dialog">Cancel</button><button class="primary" data-action="apply-panel-yaml" data-screen="${dialog.screen}" data-section="${dialog.section}">Convert and Apply</button></div></div></div>`;
    }
    if (dialog.type === "add") {
      const entities = Object.entries(this._hass?.states || {})
        .filter(([entityId]) => !dialog.domain || entityId.startsWith(`${dialog.domain}.`))
        .sort(([, left], [, right]) => {
        const leftName = left.attributes?.friendly_name || left.entity_id;
        const rightName = right.attributes?.friendly_name || right.entity_id;
        return leftName.localeCompare(rightName);
      });
      const options = entities.map(([entityId, state]) => {
        const name = state.attributes?.friendly_name || entityId;
        const domain = entityId.split(".", 1)[0];
        const icon = state.attributes?.icon || this._defaultIcon(entityId, state.attributes?.device_class);
        const search = `${name} ${entityId} ${domain}`.toLowerCase();
        const selected = (section.bindings || []).some((binding) => binding.kind === "entity" && binding.target_id === entityId);
        return `<button class="entity-picker-option ${selected ? "selected" : ""}" data-action="toggle-picker-entity" data-screen="${dialog.screen}" data-section="${dialog.section}" data-entity-id="${escapeHtml(entityId)}" data-entity-search-value="${escapeHtml(search)}"><ha-icon icon="${selected ? "mdi:checkbox-marked" : escapeHtml(icon)}"></ha-icon><span><strong>${escapeHtml(name)}</strong><small>${escapeHtml(entityId)}</small></span><em>${selected ? "SELECTED" : escapeHtml(state.state)}</em></button>`;
      }).join("");
      return `<div class="editor-modal" data-action="close-editor-dialog"><div class="editor-modal-card" data-dialog-card><header><div><p class="eyebrow">SELECT CARDS</p><h2>${escapeHtml(dialog.domain ? label(dialog.domain) : SLOT_LABELS[section.slot] || label(section.slot))}</h2></div><button data-action="close-editor-dialog" title="Close">×</button></header><p class="dialog-copy">Select one or more Home Assistant entities for this panel.</p><div class="entity-picker-search"><ha-icon icon="mdi:magnify"></ha-icon><input data-entity-search autocomplete="off" autofocus placeholder="Search entities"></div><div class="entity-picker-summary" data-entity-picker-count>${entities.length} entities</div><div class="entity-picker-list">${options}</div><p class="entity-picker-empty" data-entity-picker-empty hidden>No matching entities</p><button class="primary picker-done" data-action="close-editor-dialog">Done</button></div></div>`;
    }
    const binding = section.bindings[dialog.binding];
    const state = this._hass?.states?.[binding.target_id];
    const name = state?.attributes?.friendly_name || binding.target_id;
    const icon = binding.icon || state?.attributes?.icon || this._defaultIcon(binding.target_id, state?.attributes?.device_class);
    const storedTapMode = (section.actions || []).find((action) => action.gesture === "tap" && ["more_info", "toggle", "activate"].includes(action.type) && action.target_id === binding.target_id)?.type || "none";
    const tapMode = storedTapMode === "more_info" ? "none" : storedTapMode;
    const graphType = binding.graph_type || "auto";
    const role = binding.role || "none";
    const hiddenAttributes = new Set(["attribution", "device_class", "friendly_name", "icon", "supported_features"]);
    const domain = binding.target_id.split(".", 1)[0];
    const syntheticAttributes = domain === "climate" ? ["climate_operation", "climate_current"] : [];
    const attributeKeys = [...syntheticAttributes, "state", "last_updated", ...Object.entries(state?.attributes || {}).filter(([key, value]) => !hiddenAttributes.has(key) && !key.endsWith("_unit") && ["string", "number", "boolean"].includes(typeof value)).map(([key]) => key)];
    const selectedAttributes = new Set(binding.display_attributes || []);
    const attributeOptions = attributeKeys.map((key) => `<label class="attribute-option"><input type="checkbox" data-binding-attribute="${escapeHtml(key)}" data-screen="${dialog.screen}" data-section="${dialog.section}" data-binding="${dialog.binding}" ${selectedAttributes.has(key) ? "checked" : ""}><span>${escapeHtml(label(key))}</span><small>${escapeHtml(key === "state" ? state?.state || "unknown" : key === "last_updated" ? "Relative update time" : key === "climate_operation" ? "Action, mode, preset and target" : key === "climate_current" ? "Current temperature and humidity" : String(state?.attributes?.[key] ?? ""))}</small></label>`).join("");
    return `<div class="editor-modal" data-action="close-editor-dialog"><div class="editor-modal-card" data-dialog-card><header><div class="dialog-title"><ha-icon icon="${escapeHtml(icon)}"></ha-icon><div><p class="eyebrow">EDIT CARD</p><h2>${escapeHtml(binding.name || name)}</h2></div></div><button data-action="close-editor-dialog" title="Close">×</button></header><div class="dialog-fields"><label>DISPLAY NAME<input data-binding-name data-screen="${dialog.screen}" data-section="${dialog.section}" data-binding="${dialog.binding}" value="${escapeHtml(binding.name || "")}" placeholder="${escapeHtml(name)}" maxlength="100"></label><label>ICON OVERRIDE<button class="icon-picker-button" data-action="open-icon-browser" data-screen="${dialog.screen}" data-section="${dialog.section}" data-binding="${dialog.binding}"><ha-icon icon="${escapeHtml(binding.icon || state?.attributes?.icon || icon)}"></ha-icon><span>${escapeHtml(binding.icon || "Choose an MDI icon")}</span><ha-icon icon="mdi:magnify"></ha-icon></button></label><label>HUD ROLE<select data-binding-role data-screen="${dialog.screen}" data-section="${dialog.section}" data-binding="${dialog.binding}">${BINDING_ROLES.map((value) => `<option value="${value}" ${role === value ? "selected" : ""}>${label(value)}</option>`).join("")}</select></label><label>WHEN TAPPED<select data-binding-tap-mode data-screen="${dialog.screen}" data-section="${dialog.section}" data-binding="${dialog.binding}"><option value="none" ${tapMode === "none" ? "selected" : ""}>No action</option><option value="more_info" ${tapMode === "more_info" ? "selected" : ""}>Open controls</option><option value="toggle" ${tapMode === "toggle" ? "selected" : ""}>Toggle / run</option><option value="activate" ${tapMode === "activate" ? "selected" : ""}>Activate</option></select></label><label>GRAPH STYLE<select data-binding-graph-type data-screen="${dialog.screen}" data-section="${dialog.section}" data-binding="${dialog.binding}"><option value="auto" ${graphType === "auto" ? "selected" : ""}>Automatic</option><option value="line" ${graphType === "line" ? "selected" : ""}>Line</option><option value="bars" ${graphType === "bars" ? "selected" : ""}>Bars</option><option value="gauge" ${graphType === "gauge" ? "selected" : ""}>Gauge</option><option value="none" ${graphType === "none" ? "selected" : ""}>None</option></select></label></div>${this._cardActionSettings(section, binding, dialog)}<section class="attribute-picker"><h3>DASHBOARD DETAILS</h3><p>Select up to 20 state attributes to show on the native card.</p><div class="attribute-options">${attributeOptions}</div></section><footer><button class="danger" data-action="remove-binding" data-screen="${dialog.screen}" data-section="${dialog.section}" data-binding="${dialog.binding}">Remove Card</button><button class="primary" data-action="close-editor-dialog">Done</button></footer></div></div>`;
  }

  _cardActionSettings(section, binding, dialog) {
    const location = `data-screen="${dialog.screen}" data-section="${dialog.section}" data-binding="${dialog.binding}"`;
    const rows = ["tap", "hold"].map((gesture) => {
      const action = (section.actions || []).find((item) => item.gesture === gesture && (item.source_id || item.target_id) === binding.target_id);
      const attrs = `${location} data-card-gesture="${gesture}"`;
      const kinds = [["", "Default"], ["more_info", "Open controls"], ["toggle", "Toggle entity"], ["activate", "Run scene, script or automation"], ["navigate", "Open page"], ["call_service", "Call service"]];
      const options = kinds.filter(([kind]) => kind !== "activate" || /^(scene|script|automation)\./.test(binding.target_id))
        .map(([kind, name]) => `<option value="${kind}" ${(action?.type || "") === kind ? "selected" : ""}>${name}</option>`).join("");
      const target = action?.type === "navigate" ? `<label>Page<select ${attrs} data-card-action="target_id">${this._draft.screens.map((page) => `<option value="${escapeHtml(page.screen_id)}" ${page.screen_id === action.target_id ? "selected" : ""}>${escapeHtml(page.title)}</option>`).join("")}</select></label>` : "";
      const destination = this._draft.screens.find((page) => page.screen_id === action?.target_id);
      const viewTarget = action?.type === "navigate" && destination?.views?.length
        ? `<label>View<select ${attrs} data-card-action="view_id"><option value="">Main view</option>${destination.views.map((view) => `<option value="${escapeHtml(view.screen_id)}" ${view.screen_id === action.view_id ? "selected" : ""}>${escapeHtml(view.title)}</option>`).join("")}</select></label>`
        : "";
      const service = action?.type === "call_service" ? `<label>Service<input ${attrs} data-card-action="service" value="${escapeHtml([action.domain, action.service].join("."))}"></label><label>Target entity<input ${attrs} data-card-action="target_id" value="${escapeHtml(action.target_id || "")}"></label><label>Service data (JSON)<input ${attrs} data-card-action="data" value="${escapeHtml(JSON.stringify(action.data || {}))}"></label>` : "";
      return `<div><label>${label(gesture)} action<select ${attrs} data-card-action="type">${options}</select></label>${target}${viewTarget}${service}</div>`;
    }).join("");
    return `<section class="attribute-picker"><h3>Card actions</h3>${rows}</section>`;
  }

  _iconBrowserResults(query = "") {
    const normalized = query.trim().toLowerCase().replaceAll(" ", "-");
    const matches = normalized ? this._mdiIcons.filter((icon) => icon.includes(normalized)) : this._mdiIcons;
    return { matches, visible: matches.slice(0, 240) };
  }

  _iconBrowserOptions(query = "") {
    const { matches, visible } = this._iconBrowserResults(query);
    return {
      count: matches.length,
      html: visible.map((icon) => `<button class="mdi-icon-option" data-action="select-mdi-icon" data-icon="${escapeHtml(icon)}" title="${escapeHtml(icon)}"><ha-icon icon="${escapeHtml(icon)}"></ha-icon><span>${escapeHtml(icon.replace(/^mdi:/, ""))}</span></button>`).join(""),
    };
  }

  _renderIconBrowser() {
    if (!this._iconBrowser) return "";
    const options = this._iconBrowserOptions();
    return `<div class="editor-modal icon-browser-modal"><div class="editor-modal-card icon-browser-card"><header><div><p class="eyebrow">MATERIAL DESIGN ICONS</p><h2>Choose an icon</h2></div><button data-action="close-icon-browser" title="Close">×</button></header><div class="icon-browser-search"><ha-icon icon="mdi:magnify"></ha-icon><input data-icon-search autofocus autocomplete="off" placeholder="Search ${this._mdiIcons.length.toLocaleString()} icons"></div><div class="icon-browser-count" data-icon-browser-count>${options.count.toLocaleString()} icons</div><div class="mdi-icon-grid" data-icon-browser-results>${options.html}</div></div></div>`;
  }

  async _loadMdiIcons() {
    if (this._mdiIcons.length) return;
    const loader = document.createElement("ha-icon-picker");
    loader.hidden = true;
    this.shadowRoot.append(loader);
    await loader.updateComplete;
    for (let attempt = 0; attempt < 20 && !(loader._getIconPickerItems?.()?.length); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    this._mdiIcons = (loader._getIconPickerItems?.() || []).map((item) => item.id).filter((icon) => icon.startsWith("mdi:"));
    loader.remove();
  }

  _defaultIcon(entityId, deviceClass) {
    const domain = String(entityId).split(".", 1)[0];
    if (domain === "camera") return "mdi:cctv";
    if (domain === "climate") return "mdi:thermostat";
    if (domain === "cover") return "mdi:window-shutter";
    if (domain === "fan") return "mdi:fan";
    if (domain === "light") return "mdi:lightbulb";
    if (domain === "lock") return "mdi:lock";
    if (domain === "media_player") return "mdi:cast";
    if (domain === "switch") return "mdi:toggle-switch";
    if (domain === "vacuum") return "mdi:robot-vacuum";
    if (domain === "sensor" && deviceClass === "temperature") return "mdi:thermometer";
    if (domain === "sensor" && deviceClass === "humidity") return "mdi:water-percent";
    return "mdi:circle-outline";
  }

  _actionEditor(action, screenIndex, sectionIndex, actionIndex) {
    const location = `data-screen="${screenIndex}" data-section="${sectionIndex}" data-action-index="${actionIndex}"`;
    const target = action.type === "navigate"
      ? `<select ${location} data-action-field="target_id">${this._draft.screens.map((screen) => `<option value="${screen.screen_id}" ${screen.screen_id === action.target_id ? "selected" : ""}>${escapeHtml(screen.title)}</option>`).join("")}</select>`
      : action.type === "call_service"
        ? `<input ${location} data-action-field="target_id" value="${escapeHtml(action.target_id || "")}" placeholder="Optional entity ID"><input ${location} data-action-field="domain" value="${escapeHtml(action.domain || "")}" placeholder="Domain"><input ${location} data-action-field="service" value="${escapeHtml(action.service || "")}" placeholder="Service">`
        : `<div data-action-entity-selector="${screenIndex}-${sectionIndex}-${actionIndex}"></div>`;
    return `<div class="action-row"><select ${location} data-action-field="role"><option value="form_submit" ${action.role === "form_submit" ? "selected" : ""}>Submit Form</option><option value="form_reset" ${action.role === "form_reset" ? "selected" : ""}>Reset Form</option><option value="none" ${!action.role ? "selected" : ""}>No Role</option></select><select ${location} data-action-field="gesture"><option value="tap" ${action.gesture === "tap" ? "selected" : ""}>Tap</option><option value="hold" ${action.gesture === "hold" ? "selected" : ""}>Hold</option></select><select ${location} data-action-field="type">${ACTION_TYPES.map((type) => `<option value="${type}" ${type === action.type ? "selected" : ""}>${label(type)}</option>`).join("")}</select><input ${location} data-action-field="name" value="${escapeHtml(action.name || "")}" placeholder="Button name"><div class="action-target">${target}</div><button class="icon danger" title="Remove action" data-action="remove-section-action" data-screen="${screenIndex}" data-section="${sectionIndex}" data-index="${actionIndex}">×</button></div>`;
  }

  _displayAssignments(displays, profiles) {
    if (!displays.length) return `<div class="assignments"><h2>Displays</h2><p>No Butler displays registered yet.</p></div>`;
    return `<div class="assignments"><h2>Displays</h2>${displays.map((display) => {
      const assigned = this._snapshot.assignments?.[display.display_id] || "default";
      const savedTheme = this._snapshot.display_themes?.[display.display_id];
      const theme = DISPLAY_THEMES.includes(savedTheme) ? savedTheme : "butler_neon";
      return `<div class="display"><span><strong>${escapeHtml(display.name)}</strong><small>${escapeHtml(display.model)} / ${escapeHtml(display.viewport_class)}</small><small>${escapeHtml(display.display_id)}</small></span><label>Dashboard<select data-display-profile="${escapeHtml(display.display_id)}">${profiles.map((profile) => `<option value="${escapeHtml(profile.profile_id)}" ${profile.profile_id === assigned ? "selected" : ""}>${escapeHtml(profile.name)}</option>`).join("")}</select></label><label>Theme<select data-display-theme="${escapeHtml(display.display_id)}"><option value="butler_neon" ${theme === "butler_neon" ? "selected" : ""}>Butler Neon</option><option value="holographic_interface" ${theme === "holographic_interface" ? "selected" : ""}>Holographic Interface</option><option value="companion" ${theme === "companion" ? "selected" : ""}>Companion</option><option value="santa_claus" ${theme === "santa_claus" ? "selected" : ""}>Santa Claus · North Pole</option><option value="santa_claus__plain" ${theme === "santa_claus__plain" ? "selected" : ""}>Santa Claus · Plain background</option><option value="pickle_rick" ${theme.split("__")[0] === "pickle_rick" ? "selected" : ""}>Rick and Morty · Pickle Rick</option><option value="futurama_bender" ${theme.split("__")[0] === "futurama_bender" ? "selected" : ""}>Futurama · Bender</option><option value="hal_9000" ${theme === "hal_9000" ? "selected" : ""}>HAL 9000</option><option value="butler" ${theme === "butler" ? "selected" : ""}>Butler</option><option value="simpsons_homer" ${SIMPSONS_CHARACTERS[theme.split("__")[0]] ? "selected" : ""}>The Simpsons</option></select></label>${theme.split("__")[0] === "pickle_rick" ? `<label>Background<select data-display-pickle-background="${escapeHtml(display.display_id)}">${Object.entries(PICKLE_RICK_BACKGROUNDS).map(([key,name])=>`<option value="${key}" ${(theme.split("__")[1] || "plain") === key ? "selected" : ""}>${name}</option>`).join("")}</select></label>` : ""}${theme.split("__")[0] === "futurama_bender" ? `<label>Background<select data-display-bender-background="${escapeHtml(display.display_id)}">${Object.entries(BENDER_BACKGROUNDS).map(([key,name])=>`<option value="${key}" ${(theme.split("__")[1] || "plain") === key ? "selected" : ""}>${name}</option>`).join("")}</select></label>` : ""}${SIMPSONS_CHARACTERS[theme.split("__")[0]] ? `<label>Character<select data-display-character="${escapeHtml(display.display_id)}">${Object.entries(SIMPSONS_CHARACTERS).map(([key,name])=>`<option value="${key}" ${theme.split("__")[0] === key ? "selected" : ""}>${name}</option>`).join("")}</select></label><label>Background<select data-display-background="${escapeHtml(display.display_id)}">${Object.entries(SIMPSONS_BACKGROUNDS).map(([key,name])=>`<option value="${key}" ${(theme.split("__")[1] || "plain") === key ? "selected" : ""}>${name}</option>`).join("")}</select><small>Scenery requires Android beta.46 or later. Your saved layout stays the same.</small></label>` : ""}<button data-action="edit-display" data-display-id="${escapeHtml(display.display_id)}">Edit dashboard</button><button class="icon danger" title="Delete display" data-action="delete-display" data-display-id="${escapeHtml(display.display_id)}" data-display-name="${escapeHtml(display.name)}"><ha-icon icon="mdi:delete-outline"></ha-icon></button></div>`;
    }).join("")}</div>`;
  }

  _preview() {
    const screen = this._draft.screens.find((item) => item.screen_id === this._draft.default_screen_id) || this._draft.screens[0];
    return `<section class="preview"><div><p class="eyebrow">LIVE STRUCTURE</p><h2>${escapeHtml(screen.title)}</h2></div><div class="preview-stage ${screen.composition}">${screen.sections.map((section) => `<div class="preview-slot slot-${section.slot}"><span>${label(section.slot)}</span><strong>${label(section.type)}</strong><small>${section.bindings?.length || 0} bindings</small></div>`).join("")}</div></section>`;
  }

  _updateSelectors() {
    if (!this._hass || !this._draft || !this.shadowRoot) return;
    if (this._editorDialog?.type === "edit" && !this.shadowRoot.querySelector("[data-binding-entities-selector]")) {
      const host = document.createElement("div");
      host.dataset.bindingEntitiesSelector = `${this._editorDialog.screen}-${this._editorDialog.section}-${this._editorDialog.binding}`;
      const field = document.createElement("label");
      field.append("ADDITIONAL ENTITIES", host);
      this.shadowRoot.querySelector(".dialog-fields")?.append(field);
    }
    this.shadowRoot.querySelectorAll(".icon-picker-button").forEach((button) => {
      const input = document.createElement("input");
      input.dataset.bindingIcon = "";
      input.dataset.screen = button.dataset.screen;
      input.dataset.section = button.dataset.section;
      input.dataset.binding = button.dataset.binding;
      input.setAttribute("list", "mdi-icon-options");
      input.setAttribute("autocomplete", "off");
      input.setAttribute("placeholder", "mdi:autofill");
      input.value = this._bindingAt(button).icon || "";
      button.replaceWith(input);
    });
    this.shadowRoot.querySelectorAll("[data-entity-selector]").forEach((host) => {
      if (host.firstElementChild) {
        host.firstElementChild.hass = this._hass;
        return;
      }
      const [screenIndex, sectionIndex] = host.dataset.entitySelector.split("-").map(Number);
      const section = editingLayout(this, screenIndex).sections[sectionIndex];
      const selector = document.createElement("ha-selector");
      selector.hass = this._hass;
      selector.selector = { entity: { multiple: true } };
      selector.value = (section.bindings || []).filter((binding) => binding.kind === "entity").map((binding) => binding.target_id);
      selector.addEventListener("value-changed", (event) => {
        const nonEntities = (section.bindings || []).filter((binding) => binding.kind !== "entity");
        const values = Array.isArray(event.detail.value) ? event.detail.value : [event.detail.value].filter(Boolean);
        const existing = new Map((section.bindings || []).filter((binding) => binding.kind === "entity").map((binding) => [binding.target_id, binding]));
        section.bindings = [...nonEntities, ...values.map((target_id) => existing.get(target_id) || ({ kind: "entity", target_id }))];
        this._syncDefaultPopupActions(section, values);
      });
      host.append(selector);
    });
    this.shadowRoot.querySelectorAll("[data-action-entity-selector]").forEach((host) => {
      if (host.firstElementChild) return;
      const [screenIndex, sectionIndex, actionIndex] = host.dataset.actionEntitySelector.split("-").map(Number);
      const action = editingLayout(this, screenIndex).sections[sectionIndex].actions[actionIndex];
      const selector = document.createElement("ha-selector");
      selector.hass = this._hass;
      selector.selector = { entity: {} };
      selector.value = action.target_id || "";
      selector.addEventListener("value-changed", (event) => { action.target_id = event.detail.value; });
      host.append(selector);
    });
    this.shadowRoot.querySelectorAll("[data-recipe-entity-selector]").forEach((host) => {
      if (host.firstElementChild) return;
      const [screenIndex, sectionIndex, ...roleParts] = host.dataset.recipeEntitySelector.split("-");
      const role = roleParts.join("-");
      const section = editingLayout(this, Number(screenIndex)).sections[Number(sectionIndex)];
      const selector = document.createElement("ha-selector");
      selector.hass = this._hass;
      selector.selector = { entity: { domain: host.dataset.entityDomain } };
      selector.value = (section.bindings || []).find((binding) => binding.role === role)?.target_id || "";
      selector.setAttribute("data-placeholder", host.dataset.placeholder || "");
      selector.addEventListener("value-changed", (event) => {
        const retained = (section.bindings || []).filter((binding) => binding.role !== role);
        section.bindings = event.detail.value
          ? [...retained, { kind: "entity", target_id: event.detail.value, role }]
          : retained;
      });
      host.append(selector);
    });
    this.shadowRoot.querySelectorAll("[data-binding-entities-selector]").forEach((host) => {
      if (host.firstElementChild) return;
      const [screenIndex, sectionIndex, bindingIndex] = host.dataset.bindingEntitiesSelector.split("-").map(Number);
      const binding = editingLayout(this, screenIndex).sections[sectionIndex].bindings[bindingIndex];
      const selector = document.createElement("ha-selector");
      selector.hass = this._hass;
      selector.selector = { entity: { multiple: true } };
      selector.value = (binding.entity_ids || []).filter((entityId) => entityId !== binding.target_id);
      selector.addEventListener("value-changed", (event) => {
        const selected = Array.isArray(event.detail.value) ? event.detail.value : [event.detail.value].filter(Boolean);
        const related = selected.filter((entityId) => entityId !== binding.target_id);
        if (related.length) binding.entity_ids = [binding.target_id, ...new Set(related)]; else delete binding.entity_ids;
      });
      host.append(selector);
    });
  }

  async _onClick(event) {
    const button = event.composedPath().find((element) => element?.dataset?.action)
      || event.target.closest?.("[data-action]");
    if (!button || button.disabled) return;
    const action = button.dataset.action;
    if (action === "toggle-live") {
      await this._hass.callService("homeassistant", "toggle", { entity_id: button.dataset.entityId });
      return;
    }
    if (action === "import-lovelace") {
      await this._importLovelace();
      return;
    }
    if (action === "load-lovelace-pages") {
      await this._loadLovelacePages();
      return;
    }
    if (action === "import-lovelace-page") {
      await this._importLovelacePage();
      return;
    }
    if (action === "edit-display") {
      this._editDisplay(button.dataset.displayId);
      return;
    }
    if (action === "delete-display") {
      await this._deleteDisplay(button.dataset.displayId, button.dataset.displayName);
      return;
    }
    if (action === "import" || action === "export" || action === "new" || action === "duplicate" || action === "save" || action === "delete-profile") {
      await this[`_${action.replace("-profile", "Profile")}`]?.();
      return;
    }
    if (action === "toggle-design-ai") {
      this._designAI ||= {open: false};
      this._designAI.open = !this._designAI.open;
      if (this._designAI.open && !this._designAI.agents) await this._loadDesignAgents();
      else this._render();
      return;
    }
    if (action === "load-design-agents") { await this._loadDesignAgents(); return; }
    if (action === "send-design-ai") { await this._sendDesignPrompt(); return; }
    if (action === "save-draft") { await this._saveDraft(); return; }
    if (action === "open-draft") { this._openDraft(button.dataset.profileId); return; }
    if (action === "restore-profile") { await this._restoreProfile(); return; }
    if (action === "select-profile-button") {
      this._selectProfile(button.dataset.profileId);
      return;
    }
    if (action === "select-workspace") {
      this._activeWorkspace = button.dataset.workspace;
      this._render();
      return;
    }
    if (!this._draft) return;
    const structuralHomeActions = new Set(["remove-screen", "move-screen"]);
    const targetScreen = this._draft.screens[Number(button.dataset.screen ?? button.dataset.index)];
    if (!this._draft.layout_center && structuralHomeActions.has(action) && targetScreen?.screen_id === "home") return;
    if (action === "add-screen") this._addScreen();
    if (action === "enable-layout-center") this._enableLayoutCenter();
    if (action === "select-page-view" || action === "add-page-view" || action === "remove-page-view") {
      const page = this._draft.screens.find((item) => item.screen_id === this._activeScreenId)
        || this._draft.screens[0];
      if (action === "select-page-view") this._activeViewId = button.dataset.viewId || null;
      if (action === "add-page-view" && (page.views || []).length < 8) {
        const view = {screen_id: `view_${Date.now()}`, title: "New view", composition: "freeform_grid", sections: []};
        page.views ||= [];
        page.views.push(view);
        this._activeViewId = view.screen_id;
        if (!this._draft.layout_center) this._enableLayoutCenter();
      }
      if (action === "remove-page-view") {
        page.views = (page.views || []).filter((view) => view.screen_id !== this._activeViewId);
        for (const candidate of this._draft.screens) for (const view of [candidate, ...(candidate.views || [])]) {
          for (const section of view.sections) for (const item of section.actions || []) {
            if (item.type === "navigate" && item.target_id === page.screen_id && item.view_id === this._activeViewId) delete item.view_id;
          }
        }
        this._activeViewId = null;
      }
      this._activeSectionSlot = null;
      this._canvasCard = null;
      this._editorDialog = null;
    }
    if (action === "add-sidebar-item") this._addSidebarItem(Number(button.dataset.screen), Number(button.dataset.section));
    if (action === "remove-sidebar-item") editingLayout(this, Number(button.dataset.screen)).sections[Number(button.dataset.section)].actions.splice(Number(button.dataset.index), 1);
    if (action === "move-sidebar-item") this._moveSidebarItem(Number(button.dataset.screen), Number(button.dataset.section), Number(button.dataset.index), Number(button.dataset.direction));
    if (action === "move-sidebar-across") this._moveSidebarAcross(Number(button.dataset.screen), Number(button.dataset.section), Number(button.dataset.index), button.dataset.destination);
    if (action === "select-screen") {
      this._activeScreenId = button.dataset.screenId;
      this._activeViewId = null;
      this._activeSectionSlot = null;
    }
    if (action === "select-panel") {
      this._activeSectionSlot = button.dataset.panelSlot;
      this._canvasCard = null;
    }
    if (action === "sections-flow") {
      const screen = editingLayout(this, Number(button.dataset.screen));
      this._rememberGridLayout(screen);
      screen.grid_columns = 12;screen.grid_row_height = 120;screen.grid_gap = 16;
      screen.sections.forEach((section) => { delete section.grid_column;delete section.grid_row;section.column_span = 6;section.row_span = 3; });
    }
    if (action === "select-canvas-card") {
      const section = editingLayout(this, Number(button.dataset.screen)).sections[Number(button.dataset.section)];
      this._activeSectionSlot = section.slot;
      this._canvasCard = {sectionId:section.section_id,entityId:section.bindings[Number(button.dataset.binding)].target_id};
    }
    if (action === "add-library-entity") {
      const index = Number(button.dataset.screen), screen = editingLayout(this, index);
      this._addCanvasEntity(index, screen.sections.findIndex((section) => section.slot === this._activeSectionSlot), button.dataset.libraryEntity);
    }
    if (action === "add-library-panel") this._addFreeformSection(Number(button.dataset.screen),button.dataset.panelType);
    if (action === "duplicate-canvas-panel") {
      const screen = editingLayout(this, Number(button.dataset.screen));
      if (screen.sections.length < 20) {
        const original = screen.sections[Number(button.dataset.section)];
        this._addFreeformSection(Number(button.dataset.screen),original.type);
        const fresh = screen.sections[screen.sections.length - 1], copy = clone(original);
        Object.assign(fresh,copy,{section_id:fresh.section_id,slot:fresh.slot,title:`${original.title || label(original.type)} copy`.slice(0,80)});
        delete fresh.grid_column;delete fresh.grid_row;
      } else this._message = "This screen has 20 panels.";
    }
    if (action === "copy-card-to-view" || action === "move-card-to-view") {
      const choice = button.closest("[data-card-transfer]")?.querySelector("select")?.value;
      if (choice) {
        const [pageIndex, viewId, panelIndex] = choice.split(":");
        const page = this._draft.screens[Number(pageIndex)];
        const view = [page, ...(page?.views || [])].find((item) => item?.screen_id === viewId);
        const source = editingLayout(this, Number(button.dataset.screen))?.sections[Number(button.dataset.section)];
        const copied = action === "copy-card-to-view";
        if (transferCanvasBinding(this, source, view?.sections[Number(panelIndex)], Number(button.dataset.binding), null, copied)) {
          this._canvasCard = null;
          this._activeSectionSlot = source.slot;
          this._message = copied ? "Card copied with its actions." : "Card moved with its actions.";
        }
      }
    }
    if (action === "copy-panel-to-view" || action === "move-panel-to-view") {
      const choice = button.closest("[data-panel-transfer]")?.querySelector("select")?.value;
      if (choice) {
        const [pageIndex, viewId] = choice.split(":");
        const page = this._draft.screens[Number(pageIndex)];
        const destination = [page, ...(page?.views || [])].find((view) => view?.screen_id === viewId);
        this._transferPanel(editingLayout(this, Number(button.dataset.screen)), Number(button.dataset.section), destination, action === "move-panel-to-view");
      }
    }
    if (action === "nudge-panel") this._adjustPanel(Number(button.dataset.screen), Number(button.dataset.section), "nudge", button.dataset.direction);
    if (action === "reorder-canvas-card") {
      const screen = editingLayout(this, Number(button.dataset.screen)), section = screen.sections[Number(button.dataset.section)];
      const from = Number(button.dataset.binding), to = from + Number(button.dataset.direction);
      if (to >= 0 && to < section.bindings.length) [section.bindings[from],section.bindings[to]] = [section.bindings[to],section.bindings[from]];
    }
    if (action === "undo-grid") this._undoGridLayout(editingLayout(this, Number(button.dataset.screen)));
    if (action === "grid-viewport") this._gridViewport = button.dataset.viewport;
    if (action === "grid-preset") this._applyGridPreset(Number(button.dataset.screen), button.dataset.preset);
    if (action === "auto-grid") {
      const screen = editingLayout(this, Number(button.dataset.screen));
      this._rememberGridLayout(screen);
      screen.sections.forEach((section) => { delete section.grid_column; delete section.grid_row; });
    }
    if (action === "place-grid-panel") {
      const screen = editingLayout(this, Number(button.dataset.screen));
      const section = screen.sections.find((section) => section.slot === this._activeSectionSlot);
      if (section) {
        this._rememberGridLayout(screen);
        Object.assign(section, {grid_column: Number(button.dataset.gridColumn), grid_row: Number(button.dataset.gridRow)});
      }
    }
    if (action === "select-layout") this._applyComposition(Number(button.dataset.screen), button.dataset.composition);
    if (action === "open-panel-yaml") this._editorDialog = { type: "yaml", screen: Number(button.dataset.screen), section: Number(button.dataset.section) };
    if (action === "apply-panel-yaml") {
      await this._applyPanelYaml(Number(button.dataset.screen), Number(button.dataset.section));
      return;
    }
    if (action === "remove-screen") this._removeScreen(Number(button.dataset.index));
    if (action === "move-screen") this._move(this._draft.screens, Number(button.dataset.index), Number(button.dataset.direction));
    if (action === "add-section") this._addSection(Number(button.dataset.screen), button.dataset.slot);
    if (action === "add-freeform-section") this._addFreeformSection(Number(button.dataset.screen), button.dataset.panelType);
    if (action === "remove-section") editingLayout(this, Number(button.dataset.screen)).sections.splice(Number(button.dataset.index), 1);
    if (action === "toggle-panel-height") {
      const section = editingLayout(this, Number(button.dataset.screen)).sections[Number(button.dataset.section)];
      if (section.panel_height === "full_height") delete section.panel_height; else section.panel_height = "full_height";
    }
    if (action === "move-section") this._move(editingLayout(this, Number(button.dataset.screen)).sections, Number(button.dataset.index), Number(button.dataset.direction));
    if (action === "add-input-field" || action === "remove-input-field") {
      const section = editingLayout(this, Number(button.dataset.screen)).sections[Number(button.dataset.section)];
      section.form_fields ||= [];
      if (action === "remove-input-field") section.form_fields.splice(Number(button.dataset.index), 1);
      else if (section.form_fields.length < 24) {
        let number = section.form_fields.length + 1;
        while (section.form_fields.some((field) => field.key === `field_${number}`)) number++;
        section.form_fields.push({key: `field_${number}`, label: `Field ${number}`, kind: "text"});
        section.actions ||= [];
        const submit = section.actions.find((item) => item.role === "form_submit");
        if (submit) section.actions = [submit, ...section.actions.filter((item) => item !== submit)];
        else section.actions.unshift({gesture: "tap", type: "call_service", role: "form_submit", name: "Submit", domain: "script", service: "turn_on"});
      }
    }
    if (action === "add-section-action") this._addSectionAction(Number(button.dataset.screen), Number(button.dataset.section));
    if (action === "add-quick-command") {
      const section = editingLayout(this, Number(button.dataset.screen)).sections[Number(button.dataset.section)];
      const scriptService = Object.keys(this._hass.states || {}).find((entityId) => entityId.startsWith("script."))?.substring(7) || "turn_on";
      section.type = "quick_commands";
      section.actions ||= [];
      section.actions.push({ gesture: "tap", type: "call_service", name: "New Command", icon: "mdi:gesture-tap-button", icon_height: 48, domain: "script", service: scriptService });
    }
    if (action === "add-form-action") this._addFormAction(Number(button.dataset.screen), Number(button.dataset.section));
    if (action === "add-form-action") {
      const section = editingLayout(this, Number(button.dataset.screen)).sections[Number(button.dataset.section)];
      section.actions ||= [];
      section.actions.push({ gesture: "tap", type: "call_service", role: section.actions.some((item) => item.role === "form_submit") ? "form_reset" : "form_submit", name: "Submit", domain: "calendar", service: "create_event" });
    }
    if (action === "remove-section-action") editingLayout(this, Number(button.dataset.screen)).sections[Number(button.dataset.section)].actions.splice(Number(button.dataset.index), 1);
    if (action === "open-entity-picker") this._editorDialog = { type: "add", screen: Number(button.dataset.screen), section: Number(button.dataset.section), domain: button.dataset.entityDomain || null };
    if (action === "toggle-picker-entity") {
      this._togglePickerEntity(button);
      this._refreshPickerEntity(button);
      return;
    }
    if (action === "edit-binding") this._editorDialog = { type: "edit", screen: Number(button.dataset.screen), section: Number(button.dataset.section), binding: Number(button.dataset.binding) };
    if (action === "close-editor-dialog") {
      if (button.classList.contains("editor-modal") && event.target.closest("[data-dialog-card]")) return;
      this._editorDialog = null;
    }
    if (action === "remove-binding") {
      this._removeBinding(Number(button.dataset.screen), Number(button.dataset.section), Number(button.dataset.binding));
      this._editorDialog = null;
    }
    this._render();
  }

  _togglePickerEntity(button) {
    const section = editingLayout(this, Number(button.dataset.screen)).sections[Number(button.dataset.section)];
    const targetId = button.dataset.entityId;
    const existingIds = new Set((section.bindings || []).filter((binding) => binding.kind === "entity").map((binding) => binding.target_id));
    const wasEmpty = existingIds.size === 0;
    if (existingIds.has(targetId)) {
      section.bindings = section.bindings.filter((binding) => binding.kind !== "entity" || binding.target_id !== targetId);
    } else {
      section.bindings = [...(section.bindings || []), { kind: "entity", target_id: targetId }];
    }
    const entityIds = section.bindings.filter((binding) => binding.kind === "entity").map((binding) => binding.target_id);
    if (wasEmpty && section.type === "entity_controls" && entityIds.length) section.type = this._sectionTypeForEntities(entityIds);
    this._syncDefaultPopupActions(section, entityIds);
  }

  _refreshPickerEntity(button) {
    const section = editingLayout(this, Number(button.dataset.screen)).sections[Number(button.dataset.section)];
    const selected = (section.bindings || []).some((binding) => binding.kind === "entity" && binding.target_id === button.dataset.entityId);
    const state = this._hass?.states?.[button.dataset.entityId];
    const icon = state?.attributes?.icon || this._defaultIcon(button.dataset.entityId, state?.attributes?.device_class);
    button.classList.toggle("selected", selected);
    button.querySelector("ha-icon")?.setAttribute("icon", selected ? "mdi:checkbox-marked" : icon);
    const status = button.querySelector("em");
    if (status) status.textContent = selected ? "SELECTED" : state?.state || "unknown";
  }

  _onInput(event) {
    if (event.target.dataset.librarySearch !== undefined) {
      this._libraryQuery = event.target.value;
      this.shadowRoot.querySelector(".visual-library-entities").innerHTML = this._visualLibraryEntities(Number(event.target.dataset.libraryScreen));
      return;
    }
    if (event.target.dataset.actionIndex !== undefined
      && (event.target.dataset.actionField !== undefined || event.target.dataset.actionServiceCall !== undefined)) {
      this._updateActionInput(event.target);
      return;
    }
    if (event.target.dataset.sectionSecondaryHeading !== undefined) {
      const section = editingLayout(this, Number(event.target.dataset.screen)).sections[Number(event.target.dataset.section)];
      const heading = event.target.value.trim();
      if (heading) section.secondary_title = heading; else delete section.secondary_title;
      return;
    }
    if (event.target.dataset.sectionHeading !== undefined) {
      const section = editingLayout(this, Number(event.target.dataset.screen)).sections[Number(event.target.dataset.section)];
      const heading = event.target.value.trim();
      if (heading) section.title = heading; else delete section.title;
      return;
    }
    if (event.target.dataset.entitySearch === undefined) return;
    const query = event.target.value.trim().toLowerCase();
    const options = [...this.shadowRoot.querySelectorAll("[data-entity-search-value]")];
    let visible = 0;
    options.forEach((option) => {
      option.hidden = Boolean(query) && !option.dataset.entitySearchValue.includes(query);
      if (!option.hidden) visible += 1;
    });
    this.shadowRoot.querySelector("[data-entity-picker-count]").textContent = `${visible} ${visible === 1 ? "entity" : "entities"}`;
    this.shadowRoot.querySelector("[data-entity-picker-empty]").hidden = visible !== 0;
  }

  _onChange(event) {
    if (event.target.type === "number" && !event.target.checkValidity()) { event.target.reportValidity(); return; }
    if (event.composedPath().some((element) => element?.localName === "ha-selector")) return;
    const element = event.target;
    if (element.id === "lovelace-dashboard") {
      this._lovelaceDashboardPath = element.value;
      this._lovelaceSource = null;
      this._lovelaceViewIndex = 0;
      return;
    }
    if (element.hasAttribute("data-editor-display")) {
      if (element.value) this._editDisplay(element.value);
      return;
    }
    if (element.id === "layout-preview-theme") {
      this._previewTheme = element.value;
      this._render();
      return;
    }
    if (element.id === "lovelace-view") {
      this._lovelaceViewIndex = Number(element.value);
      return;
    }
    if (element.id === "lovelace-import-mode") {
      this._lovelaceImportMode = element.value;
      this._render();
      return;
    }
    if (element.dataset.action === "select-profile") {
      this._selectProfile(element.value);
      return;
    }
    if (element.dataset.displayProfile) {
      const theme = this._snapshot.display_themes?.[element.dataset.displayProfile] || "butler_neon";
      this._assign(element.dataset.displayProfile, element.value, theme);
      return;
    }
    if (element.dataset.displayPickleBackground) {
      if (!Object.hasOwn(PICKLE_RICK_BACKGROUNDS, element.value)) return;
      const displayId = element.dataset.displayPickleBackground;
      if (this._snapshot.display_themes?.[displayId]?.split("__")[0] !== "pickle_rick") return;
      const profileId = this._snapshot.assignments?.[displayId] || "default";
      this._assign(displayId, profileId, "pickle_rick" + (element.value === "plain" ? "" : `__${element.value}`));
      return;
    }
    if (element.dataset.displayBenderBackground) {
      if (!Object.hasOwn(BENDER_BACKGROUNDS, element.value)) return;
      const displayId = element.dataset.displayBenderBackground;
      if (this._snapshot.display_themes?.[displayId]?.split("__")[0] !== "futurama_bender") return;
      const profileId = this._snapshot.assignments?.[displayId] || "default";
      this._assign(displayId, profileId, "futurama_bender" + (element.value === "plain" ? "" : `__${element.value}`));
      return;
    }
    if (element.dataset.displayBackground) {
      if (!SIMPSONS_BACKGROUNDS[element.value]) return;
      const displayId = element.dataset.displayBackground;
      const character = this._snapshot.display_themes?.[displayId]?.split("__")[0];
      if (!SIMPSONS_CHARACTERS[character]) return;
      const profileId = this._snapshot.assignments?.[displayId] || "default";
      this._assign(displayId, profileId, character + (element.value === "plain" ? "" : `__${element.value}`));
      return;
    }
    if (element.dataset.displayCharacter) {
      if (!SIMPSONS_CHARACTERS[element.value]) return;
      const displayId = element.dataset.displayCharacter;
      const background = this._snapshot.display_themes?.[displayId]?.split("__")[1] || "plain";
      const profileId = this._snapshot.assignments?.[displayId] || "default";
      this._assign(displayId, profileId, element.value + (background === "plain" ? "" : `__${background}`));
      return;
    }
    if (element.dataset.displayTheme) {
      const profileId = this._snapshot.assignments?.[element.dataset.displayTheme] || "default";
      this._assign(element.dataset.displayTheme, profileId, element.value);
      return;
    }
    if (!this._draft) return;
    if (element.dataset.quickPanel !== undefined) {
      const section = editingLayout(this, Number(element.dataset.screen)).sections[Number(element.value)];
      this._activeSectionSlot = section.slot; this._canvasCard = null; this._render(); return;
    }
    if (element.dataset.quickPosition !== undefined || element.dataset.quickSize !== undefined) {
      if (!element.value) return;
      this._adjustPanel(Number(element.dataset.screen), Number(element.dataset.section), element.dataset.quickSize || "position", element.value);
      this._render(); return;
    }
    if (element.dataset.formTarget !== undefined) {
      const section = editingLayout(this, Number(element.dataset.screen)).sections[Number(element.dataset.section)];
      const target = element.value;
      if (!target) section.actions = (section.actions || []).filter((item) => item.role !== "form_submit");
      else {
        const domain = target.split(".", 1)[0];
        const action = section.actions?.find((item) => item.role === "form_submit") || { gesture: "tap", type: "call_service", role: "form_submit", name: "Submit" };
        Object.assign(action, { gesture: "tap", type: "call_service", role: "form_submit", domain, service: domain === "automation" ? "trigger" : "turn_on", target_id: target });
        if (domain === "script" && section.form_fields?.length) {
          action.service = target.split(".")[1];
          delete action.target_id;
        }
        section.actions = [action, ...(section.actions || []).filter((item) => item !== action && item.role !== "form_submit")];
      }
      this._render();
      return;
    }
    if (element.dataset.greetingWeather !== undefined) {
      if (element.value) this._draft.greeting_weather_entity_id = element.value;
      else delete this._draft.greeting_weather_entity_id;
      return;
    }
    if (element.dataset.weatherEntity !== undefined) {
      const section = editingLayout(this, Number(element.dataset.screen)).sections[Number(element.dataset.section)];
      const retained = (section.bindings || []).filter((binding) => !binding.target_id?.startsWith("weather.") && binding.role !== "weather_source");
      section.bindings = element.value ? [...retained, { kind: "entity", target_id: element.value, role: "weather_source" }] : retained;
      this._render();
      return;
    }
    if (element.dataset.weatherForecast !== undefined) {
      const section = editingLayout(this, Number(element.dataset.screen)).sections[Number(element.dataset.section)];
      section.forecast_type = element.value;
      return;
    }
    if (element.dataset.bindingName !== undefined) {
      const binding = this._bindingAt(element);
      const name = element.value.trim();
      if (name) binding.name = name; else delete binding.name;
      this._render();
      return;
    }
    if (element.dataset.bindingGroup !== undefined) {
      const binding = this._bindingAt(element);
      const group = element.value.trim();
      if (group) binding.group = group; else delete binding.group;
      this._render();
      return;
    }
    if (element.dataset.showPageHeader !== undefined) {
      const screen = editingLayout(this, Number(element.dataset.screen));
      if (element.checked) delete screen.show_header; else screen.show_header = false;
      this._render();return;
    }
    if (element.dataset.designTitle !== undefined || element.dataset.designText !== undefined || element.dataset.designImage !== undefined) {
      const section = editingLayout(this, Number(element.dataset.screen)).sections[Number(element.dataset.section)];
      const field = element.dataset.designTitle !== undefined ? "title" : element.dataset.designText !== undefined ? "secondary_title" : "default_image";
      const value = element.value.trim();
      if (value) section[field] = value; else delete section[field];
      this._render();return;
    }
    if (element.dataset.moveCanvasCard !== undefined) {
      this._moveCanvasBinding({screen:Number(element.dataset.screen),section:Number(element.dataset.section),binding:Number(element.dataset.binding)},Number(element.dataset.screen),Number(element.value));
      this._render();return;
    }
    if (element.dataset.bindingDisplayMode !== undefined) {
      const binding = this._bindingAt(element);
      if (element.value === "tile") {
        binding.display_mode = "tile";
        binding.card_width ||= 2;
      } else delete binding.display_mode;
      this._render();
      return;
    }
    if (element.dataset.bindingCardWidth !== undefined || element.dataset.bindingCardHeight !== undefined || element.dataset.bindingCardShape !== undefined) {
      const binding = this._bindingAt(element);
      if (element.dataset.bindingCardWidth !== undefined) binding.card_width = Number(element.value);
      if (element.dataset.bindingCardHeight !== undefined) binding.card_height = Number(element.value);
      if (element.dataset.bindingCardShape !== undefined) binding.card_shape = element.value;
      this._render();
      return;
    }
    if (element.dataset.sectionHeading !== undefined) {
      const section = editingLayout(this, Number(element.dataset.screen)).sections[Number(element.dataset.section)];
      const heading = element.value.trim();
      if (heading) section.title = heading; else delete section.title;
      return;
    }
    if (element.dataset.bindingAttribute !== undefined) {
      const binding = this._bindingAt(element);
      const selected = new Set(binding.display_attributes || []);
      if (element.checked) selected.add(element.dataset.bindingAttribute); else selected.delete(element.dataset.bindingAttribute);
      binding.display_attributes = [...selected].slice(0, 20);
      this._render();
      return;
    }
    if (element.dataset.bindingGraphType !== undefined) {
      const binding = this._bindingAt(element);
      binding.graph_type = element.value;
      return;
    }
    if (element.dataset.bindingRole !== undefined) {
      const binding = this._bindingAt(element);
      if (element.value === "none") delete binding.role; else binding.role = element.value;
      return;
    }
    if (element.dataset.bindingIcon !== undefined) {
      const binding = this._bindingAt(element);
      const icon = element.value.trim();
      if (icon && !icon.startsWith("mdi:")) {
        this._message = "Icons must use the mdi:name format.";
      } else {
        if (icon) binding.icon = icon; else delete binding.icon;
        this._message = "";
      }
      this._render();
      return;
    }
    if (element.dataset.bindingToggle !== undefined) {
      const section = editingLayout(this, Number(element.dataset.screen)).sections[Number(element.dataset.section)];
      const binding = section.bindings[Number(element.dataset.binding)];
      this._setBindingTapAction(section, binding.target_id, element.checked ? "toggle" : "none");
      this._render();
      return;
    }
    if (element.dataset.bindingTapMode !== undefined) {
      const section = editingLayout(this, Number(element.dataset.screen)).sections[Number(element.dataset.section)];
      const binding = section.bindings[Number(element.dataset.binding)];
      this._setBindingTapAction(section, binding.target_id, element.value);
      this._render();
      return;
    }
    if (!element.dataset.profileField && element.dataset.screen === undefined) return;
    if (element.dataset.profileField) this._draft[element.dataset.profileField] = element.value;
    if (element.dataset.screen !== undefined && element.dataset.section === undefined) {
      const screen = editingLayout(this, Number(element.dataset.screen));
      if (element.dataset.field === "composition") {
        this._applyComposition(Number(element.dataset.screen), element.value);
        this._render();
        return;
      }
      if (["grid_columns", "grid_row_height", "grid_gap"].includes(element.dataset.field)) this._rememberGridLayout(screen);
      screen[element.dataset.field] = ["grid_columns", "grid_row_height", "grid_gap", "font_scale"].includes(element.dataset.field) ? Number(element.value) : element.value;
      if (element.dataset.field === "command_layout") { this._render(); return; }
    }
    if (element.dataset.section !== undefined) {
      const section = editingLayout(this, Number(element.dataset.screen)).sections[Number(element.dataset.section)];
      if (element.dataset.cardAction !== undefined) {
        const binding = section.bindings[Number(element.dataset.binding)];
        const {cardAction, cardGesture} = element.dataset;
        section.actions ||= [];
        const index = section.actions.findIndex((item) => item.gesture === cardGesture && (item.source_id || item.target_id) === binding.target_id);
        if (cardAction === "type") {
          if (index === -1 && section.actions.length >= 20) { this._message = "This panel has 20 actions."; this._render(); return; }
          if (index !== -1) section.actions.splice(index, 1);
          if (element.value) {
            const item = {gesture: cardGesture, type: element.value, source_id: binding.target_id};
            if (item.type === "navigate") item.target_id = this._draft.default_screen_id;
            else if (item.type === "call_service") Object.assign(item, {domain: "script", service: "turn_on"});
            else item.target_id = binding.target_id;
            section.actions.push(item);
          }
        } else if (index !== -1) {
          const item = section.actions[index];
          if (cardAction === "service") {
            const [domain, service] = element.value.trim().split(".");
            if (domain && service) Object.assign(item, {domain, service});
          } else if (cardAction === "data") {
            try {
              const data = JSON.parse(element.value || "{}");
              if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Expected an object");
              item.data = data;
              this._message = "";
            } catch (_) { this._message = "Service data must be a JSON object."; }
          } else if (cardAction === "view_id") {
            if (element.value) item.view_id = element.value; else delete item.view_id;
          } else {
            if (element.value.trim()) item.target_id = element.value.trim(); else delete item.target_id;
            if (item.type === "navigate") delete item.view_id;
          }
        }
        this._render();
        return;
      }
      if (element.dataset.formField !== undefined) {
        const field = section.form_fields[Number(element.dataset.formFieldIndex)];
        const key = element.dataset.formField;
        if (key === "required") field.required = element.checked;
        else if (key === "options") field.options = element.value.split(",").map((value) => value.trim()).filter(Boolean);
        else if (["minimum", "maximum"].includes(key)) {
          if (element.value === "") delete field[key]; else field[key] = Number(element.value);
        } else field[key] = element.value.trim();
        if (key === "kind") this._render();
        return;
      }
      if (element.dataset.responsiveField !== undefined) {
        const {viewport, responsiveField} = element.dataset;
        section.responsive ||= {};
        const layout = section.responsive[viewport] ||= {};
        if (element.value === "") delete layout[responsiveField];
        else layout[responsiveField] = Math.min(Number(element.max), Math.max(Number(element.min), Number(element.value)));
        if (!Object.keys(layout).length) delete section.responsive[viewport];
        this._render();
        return;
      }
      if (element.dataset.listField !== undefined) {
        section.list_detail ||= {};
        const value = element.value.trim();
        if (value) section.list_detail[element.dataset.listField] = value;
        else delete section.list_detail[element.dataset.listField];
        return;
      }
      if (element.dataset.formActionName !== undefined) {
        const action = section.actions?.find((item) => item.role === "form_submit");
        if (action) action.name = element.value.trim() || "Submit";
        return;
      }
      if (element.dataset.sectionType !== undefined) {
        section.type = element.value;
        this._render();
        return;
      }
      if (element.dataset.actionIndex !== undefined) {
        if (element.dataset.actionJson !== undefined) {
          const action = section.actions[Number(element.dataset.actionIndex)];
          try {
            if (element.value.trim()) action.data = JSON.parse(element.value); else delete action.data;
            this._message = "";
          } catch (_) {
            this._message = "Service data must be valid JSON.";
          }
        } else {
          this._updateActionInput(element);
        }
        const action = section.actions[Number(element.dataset.actionIndex)];
        if (element.dataset.actionField === "type") this._resetAction(action, element.value);
      } else {
        if (["column_span", "row_span", "grid_column", "grid_row"].includes(element.dataset.field)) this._rememberGridLayout(editingLayout(this, Number(element.dataset.screen)));
        section[element.dataset.field] = element.type === "number" || ["column_span", "row_span", "grid_column", "grid_row"].includes(element.dataset.field) ? Number(element.value) : element.value;
      }
    }
    this._render();
  }

  _updateActionInput(element) {
    const section = editingLayout(this, Number(element.dataset.screen)).sections[Number(element.dataset.section)];
    const action = section.actions[Number(element.dataset.actionIndex)];
    if (element.dataset.actionServiceCall !== undefined) {
      const [domain, ...serviceParts] = element.value.trim().split(".");
      action.domain = domain || "";
      action.service = serviceParts.join(".");
    } else if (element.dataset.actionField === "icon_height") {
      action.icon_height = Math.max(24, Math.min(120, Number(element.value) || 48));
    } else if (element.dataset.actionField === "target_id" && !element.value.trim()) {
      delete action.target_id;
    } else if (element.dataset.actionField === "role" && element.value === "none") {
      delete action.role;
    } else {
      action[element.dataset.actionField] = element.value;
    }
  }

  _new() {
    const base = `profile_${Date.now()}`;
    this._draft = {schema_version:1,layout_center:true,profile_id:base,name:"New Profile",default_screen_id:"home",screens:[{screen_id:"home",title:"Home",composition:"freeform_grid",grid_columns:12,grid_row_height:120,grid_gap:16,sections:[]}]};
    this._activeWorkspace = "screens";
    this._activeScreenId = "home";
    this._draft.screens.forEach((screen) => this._ensureScreenSections(screen));
    this._selectedId = null;
    this._message = "New profile is not saved yet.";
    this._render();
  }

  _selectProfile(profileId) {
    const profile = this._snapshot?.profiles?.find((candidate) => candidate.profile_id === profileId);
    if (!profile) return;
    this._selectedId = profileId;
    this._draft = clone(profile);
    this._draft.screens.forEach((screen) => this._ensureScreenSections(screen));
    this._loadedProfile = clone(profile);
    this._activeScreenId = this._draft.default_screen_id;
    this._activeViewId = null;
    this._editorDialog = null;
    this._message = "";
    this._render();
  }

  _duplicate() {
    const copy = clone(this._draft);
    copy.profile_id = `${copy.profile_id}_copy_${Date.now()}`;
    copy.name = `${copy.name} Copy`;
    this._draft = copy;
    this._selectedId = null;
    this._message = "Duplicated profile is not saved yet.";
    this._render();
  }

  async _saveDraft() {
    if (this._saving || !this._draft) return;
    this._saving = true;
    this._render();
    try {
      const {profile} = await this._hass.callWS({type: "biofects_butler/save_profile_draft", profile: this._draft});
      const drafts = (this._draftLibrary?.drafts || []).filter((draft) => draft.profile_id !== profile.profile_id);
      this._draftLibrary = {...this._draftLibrary, drafts: [...drafts, profile]};
      this._message = "Draft saved. Displays still use the published profile.";
    } catch (error) {
      this._message = error?.message || "Draft could not be saved.";
    } finally {
      this._saving = false;
      this._render();
    }
  }

  _openDraft(profileId) {
    const draft = this._draftLibrary?.drafts?.find((item) => item.profile_id === profileId);
    if (!draft) return;
    const current = this._snapshot.profiles.find((item) => item.profile_id === profileId);
    this._draft = clone(draft);
    this._selectedId = current?.profile_id || null;
    this._loadedProfile = current ? clone(current) : null;
    this._activeScreenId = draft.default_screen_id;
    this._activeViewId = null;
    this._activeSectionSlot = null;
    this._message = "Editing saved draft.";
    this._render();
  }

  async _restoreProfile() {
    if (this._saving || !this._draft || !confirm("Republish the previous layout to its assigned displays?")) return;
    try {
      const {profile} = await this._hass.callWS({type: "biofects_butler/restore_profile", profile_id: this._draft.profile_id});
      await this._load(profile.profile_id);
      this._message = "Previous layout published.";
    } catch (error) {
      this._message = error?.message || "Previous layout could not be restored.";
    }
    this._render();
  }

  async _save() {
    if (this._saving) return;
    this._draft.name = this._draft.name.trim();
    this._saving = true;
    this._message = "Saving profile...";
    this._render();
    try {
      if (this._selectedId && this._loadedProfile) {
        const latestSnapshot = await this._hass.callWS({ type: "biofects_butler/get_dashboard_profiles" });
        const latest = (latestSnapshot.profiles || []).find((profile) => profile.profile_id === this._selectedId);
        if (latest && JSON.stringify(latest) !== JSON.stringify(this._loadedProfile)) {
          this._snapshot = latestSnapshot;
          this._message = "This profile changed in another Butler tab or display. Reload this page before saving so newer panel settings are not lost.";
          return;
        }
      }
      const result = await this._hass.callWS({
        type: "biofects_butler/save_dashboard_profile", profile: this._draft,
        ...(this._selectedId && this._loadedProfile ? {expected: this._loadedProfile} : {}),
      });
      await this._load(result.profile.profile_id);
      this._message = "Profile saved.";
    } catch (error) {
      this._message = error?.message || "Profile validation failed.";
    } finally {
      this._saving = false;
      this._render();
    }
  }

  async _deleteProfile() {
    if (!confirm(`Delete ${this._draft.name}? Displays assigned to it will use the default HUD.`)) return;
    try {
      await this._hass.callWS({ type: "biofects_butler/delete_dashboard_profile", profile_id: this._draft.profile_id });
      this._selectedId = null;
      await this._load();
    } catch (error) {
      this._message = error?.message || "Profile could not be deleted.";
      this._render();
    }
  }

  async _assign(displayId, profileId, theme) {
    try {
      await this._hass.callWS({ type: "biofects_butler/assign_dashboard_profile", display_id: displayId, profile_id: profileId, theme });
      this._snapshot.assignments[displayId] = profileId;
      this._snapshot.display_themes ||= {};
      this._snapshot.display_themes[displayId] = theme;
      this._message = "Display settings saved.";
    } catch (error) {
      this._message = error?.message || "Display assignment failed.";
    }
    this._render();
  }

  async _deleteDisplay(displayId, displayName) {
    if (!confirm(`Delete ${displayName} (${displayId})? It will register again if that device reconnects.`)) return;
    try {
      await this._hass.callWS({ type: "biofects_butler/delete_display", display_id: displayId });
      await this._load(this._selectedId);
      this._message = "Display removed.";
    } catch (error) {
      this._message = error?.message || "Display could not be deleted.";
      this._render();
    }
  }

  _addScreen() {
    const id = `screen_${Date.now()}`;
    const screen = { screen_id: id, title: "New Screen", composition: "freeform_grid", sections: [] };
    this._draft.screens.push(screen);
    this._seedScreenSections(screen);
    this._activeScreenId = id;
  }

  _removeScreen(index) {
    const screen = this._draft.screens[index];
    if (!screen || this._draft.screens.length === 1 || (!this._draft.layout_center && screen.screen_id === "home")) return;
    if (!confirm(`Delete dashboard ${screen.title}? Save the profile to make this permanent.`)) return;
    const [removed] = this._draft.screens.splice(index, 1);
    for (const page of this._draft.screens) {
      for (const view of [page, ...(page.views || [])]) {
        for (const section of view.sections) {
          section.actions = (section.actions || []).filter((action) => action.type !== "navigate" || action.target_id !== removed.screen_id);
          if (section.form_destination === removed.screen_id) delete section.form_destination;
        }
      }
    }
    if (removed.screen_id === this._draft.default_screen_id) this._draft.default_screen_id = this._draft.screens[0].screen_id;
    if (removed.screen_id === this._activeScreenId) this._activeScreenId = this._draft.screens[0].screen_id;
    this._message = `Dashboard ${removed.title} removed from the draft. Save the profile to apply.`;
  }

  _addSection(screenIndex, requestedSlot) {
    const screen = editingLayout(this, screenIndex);
    if (!screen || screen.composition === "freeform_grid") return;
    const used = new Set(screen.sections.map((section) => section.slot));
    const slotName = COMPOSITIONS[screen.composition].find((candidate) => candidate === requestedSlot && !used.has(candidate));
    if (slotName) screen.sections.push({ section_id: `${slug(slotName)}_${Date.now()}`, type: slotName === "media" ? "media" : slotName === "events" ? "events" : "entity_controls", slot: slotName, bindings: [], actions: [] });
  }

  _addFreeformSection(screenIndex, type) {
    const screen = editingLayout(this, screenIndex);
    if (!screen || screen.composition !== "freeform_grid" || screen.sections.length >= 20 || !SECTION_TYPES.includes(type)) return;
    const used = new Set(screen.sections.map((section) => section.slot));
    let index = 1;
    while (used.has(`panel_${index}`)) index += 1;
    const slot = `panel_${index}`;
    screen.sections.push({
      section_id: `${slot}_${Date.now()}`,
      type,
      slot,
      bindings: [],
      actions: [],
      column_span: Math.max(1,Math.ceil(Number(screen.grid_columns || 4) / 2)),
      row_span: screen.grid_row_height && screen.grid_row_height <= 120 ? 3 : 1,
    });
    this._activeSectionSlot = slot;
    this._canvasCard = null;
  }

  _addSectionAction(screenIndex, sectionIndex) {
    const section = editingLayout(this, screenIndex).sections[sectionIndex];
    section.actions ||= [];
    if (section.type === "list_detail") {
      section.actions.push({ gesture: "tap", type: "call_service", name: "Run action", domain: "script", service: "turn_on" });
      return;
    }
    const entityId = section.bindings?.find((binding) => binding.kind === "entity")?.target_id
      || Object.keys(this._hass.states || {})[0];
    section.actions.push(entityId
      ? { gesture: "tap", type: "more_info", target_id: entityId }
      : { gesture: "tap", type: "navigate", target_id: this._draft.default_screen_id });
  }

  _ensureHomeSidebarBlueprint(screen) {
    const sidebarSections = ["left_menu", "right_menu"].map((slot) => screen.sections.find((section) => section.slot === slot));
    if (sidebarSections.some((section) => section?.actions?.some((action) => action.type === "navigate"))) return;
    const pages = this._draft.screens.filter((candidate) => candidate.screen_id !== "home");
    pages.slice(0, 10).forEach((page, index) => {
      const section = sidebarSections[index % 2];
      if (!section) return;
      section.actions ||= [];
      section.actions.push({ gesture: "tap", type: "navigate", target_id: page.screen_id });
    });
  }

  _addSidebarItem(screenIndex, sectionIndex) {
    const screen = editingLayout(this, screenIndex);
    const section = screen.sections[sectionIndex];
    const assigned = new Set(screen.sections.filter((candidate) => ["left_menu", "right_menu"].includes(candidate.slot)).flatMap((candidate) => (candidate.actions || []).filter((action) => action.type === "navigate").map((action) => action.target_id)));
    const page = this._draft.screens.find((candidate) => candidate.screen_id !== "home" && !assigned.has(candidate.screen_id));
    if (!page || (section.actions || []).filter((action) => action.type === "navigate").length >= 5) return;
    section.actions ||= [];
    section.actions.push({ gesture: "tap", type: "navigate", target_id: page.screen_id });
  }

  _moveSidebarItem(screenIndex, sectionIndex, actionIndex, direction) {
    const actions = editingLayout(this, screenIndex).sections[sectionIndex].actions;
    const positions = actions.map((action, index) => action.type === "navigate" ? index : -1).filter((index) => index >= 0).slice(0, 5);
    const position = positions.indexOf(actionIndex);
    const destination = positions[position + direction];
    if (position < 0 || destination === undefined) return;
    [actions[actionIndex], actions[destination]] = [actions[destination], actions[actionIndex]];
  }

  _moveSidebarAcross(screenIndex, sectionIndex, actionIndex, destinationSlot) {
    const screen = editingLayout(this, screenIndex);
    const source = screen.sections[sectionIndex];
    const destination = screen.sections.find((section) => section.slot === destinationSlot);
    if (!destination || (destination.actions || []).filter((action) => action.type === "navigate").length >= 5) return;
    const [action] = source.actions.splice(actionIndex, 1);
    if (!action || action.type !== "navigate") return;
    destination.actions ||= [];
    destination.actions.push(action);
  }

  _ensureScreenSections(screen) {
    const slots = COMPOSITIONS[screen.composition] || COMPOSITIONS.focused_control;
    const scriptService = Object.keys(this._hass?.states || {}).find((entityId) => entityId.startsWith("script."))?.substring(7) || "turn_on";
    screen.sections = (screen.sections || [])
      .filter((section) => screen.composition === "freeform_grid" || slots.includes(section.slot))
      .map((section) => {
        const actions = (section.actions || []).map((action) => section.type !== "quick_commands" || ["call_service", "toggle"].includes(action.type)
          ? action
          : {
              gesture: "tap",
              type: "call_service",
              name: action.name,
              icon: action.icon,
              icon_height: action.icon_height,
              domain: "script",
              service: scriptService,
            });
        return { ...section, bindings: section.bindings || [], actions };
      });
  }

  _seedScreenSections(screen) {
    if (screen.composition === "freeform_grid") {
      screen.sections = [{ section_id: `panel_1_${Date.now()}`, type: "entity_controls", slot: "panel_1", bindings: [], actions: [], column_span: Math.ceil(Number(screen.grid_columns || 4) / 2), row_span: screen.grid_row_height && screen.grid_row_height <= 120 ? 3 : 1 }];
      return;
    }
    const slots = COMPOSITIONS[screen.composition] || COMPOSITIONS.focused_control;
    screen.sections = slots.map((slot, index) => ({ section_id: `${slug(slot)}_${Date.now()}_${index}`, type: slot === "media" ? "media" : slot === "events" ? "events" : "entity_controls", slot, bindings: [], actions: [] }));
  }

  _enableLayoutCenter() {
    this._draft.layout_center = true;
    for (const page of this._draft.screens) {
      for (const layout of [page, ...(page.views || [])]) this._convertToCanvas(layout);
    }
    this._activeSectionSlot = null;
    this._canvasCard = null;
  }

  _convertToCanvas(screen) {
    if (screen.composition === "freeform_grid") return;
    const previousComposition = screen.composition;
    screen.composition = "freeform_grid";
    screen.sections.forEach((section, index) => {
      if (previousComposition === "radial_command_overview" && section.slot === "reactor") section.type = "assistant";
      if (previousComposition === "security_camera_board" && ["camera_primary", "camera_grid"].includes(section.slot)) section.type = "cameras";
      if (previousComposition === "focused_control" && section.type === "events" && section.initial_view !== "listWeek") section.initial_view = "month";
      section.slot = `panel_${index + 1}`;
      section.column_span = Number(section.column_span || 2);
      section.row_span = Number(section.row_span || 1);
    });
    if (!screen.sections.length) this._seedScreenSections(screen);
  }

  _applyComposition(screenIndex, composition) {
    const screen = editingLayout(this, screenIndex);
    if (!screen || !Object.hasOwn(COMPOSITIONS, composition) || screen.composition === composition) return;
    const slots = COMPOSITIONS[composition];
    const isHome = screen.screen_id === "home";
    const previousComposition = screen.composition;
    if (composition === "freeform_grid") {
      this._convertToCanvas(screen);
      return;
    }
    if (screen.sections.length > slots.length) {
      this._message = "This preset has fewer slots than your current layout. Use a canvas arrangement to keep all panels.";
      return;
    }
    screen.composition = composition;
    if (isHome && previousComposition === "freeform_grid" && composition === "radial_command_overview") {
      const contentSlots = ["overview", "reactor", "media", "events"];
      const mapped = [];
      for (const section of screen.sections) {
        const preferred = section.type === "assistant" || section.section_id === "assistant" ? "reactor"
          : section.type === "media" ? "media"
            : section.type === "events" ? "events"
              : section.type === "status_overview" || section.section_id.includes("overview") ? "overview"
                : null;
        const slot = (preferred && contentSlots.includes(preferred) && !mapped.some((item) => item.slot === preferred))
          ? preferred
          : contentSlots.find((candidate) => !mapped.some((item) => item.slot === candidate));
        if (!slot) {
          this._message = "Command Center supports up to four Home content panels. Remove extra panels before switching layouts.";
          screen.composition = previousComposition;
          this._render();
          return;
        }
        mapped.push({ ...section, slot });
      }
      for (const slot of slots) {
        if (mapped.some((section) => section.slot === slot)) continue;
        mapped.push({
          section_id: `${slug(slot)}_${Date.now()}_${mapped.length}`,
          type: slot === "left_menu" || slot === "right_menu" ? "orbital_menu" : slot === "reactor" ? "assistant" : slot === "media" ? "media" : slot === "events" ? "events" : "status_overview",
          slot,
          bindings: [],
          actions: [],
        });
      }
      screen.sections = mapped;
      this._ensureHomeSidebarBlueprint(screen);
      return;
    }
    screen.sections = screen.sections.slice(0, slots.length).map((section, index) => ({ ...section, slot: slots[index] }));
  }

  _syncDefaultPopupActions(section, entityIds) {
    const validTargets = new Set(entityIds);
    section.actions = (section.actions || []).filter((action) =>
      !["more_info", "toggle", "activate"].includes(action.type) || validTargets.has(action.target_id),
    );
  }

  _bindingAt(element) {
    return editingLayout(this, Number(element.dataset.screen)).sections[Number(element.dataset.section)].bindings[Number(element.dataset.binding)];
  }

  _setBindingTapAction(section, entityId, type) {
    if (type === "activate" && !/^(scene|script|automation)\./.test(entityId)) { this._message = "Run is available for scenes, scripts and automations.";return; }
    const otherActions = (section.actions || []).filter((action) => action.target_id !== entityId || action.gesture !== "tap" || !["more_info", "toggle", "activate"].includes(action.type));
    if (type !== "none" && otherActions.length >= 20) { this._message = "This panel has 20 actions. Remove an action before adding another.";return; }
    section.actions = type === "none" ? otherActions : [{gesture:"tap",type,target_id:entityId},...otherActions];
  }

  _removeBinding(screenIndex, sectionIndex, bindingIndex) {
    const section = editingLayout(this, screenIndex).sections[sectionIndex];
    const [binding] = section.bindings.splice(bindingIndex, 1);
    if (binding?.kind === "entity") section.actions = (section.actions || []).filter((action) => (action.source_id || action.target_id) !== binding.target_id);
  }

  _onCanvasResize(event) {
    const handle = event.target.closest(".canvas-resize");
    if (!handle || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    event.stopPropagation();
    const screen = editingLayout(this, Number(handle.dataset.resizeScreen));
    const index = Number(handle.dataset.resizeIndex);
    const section = screen.sections[index];
    const placement = dashboardGridPlacements(screen)[index];
    const panel = handle.closest(".canvas-panel");
    const canvas = panel.closest(".advanced-canvas");
    const gap = Number(screen.grid_gap ?? 10) / 3;
    const stepX = (canvas.getBoundingClientRect().width + gap) / Number(screen.grid_columns || 4);
    const stepY = Math.round(Number(screen.grid_row_height || 240) / 2) + gap;
    const startX = event.clientX, startY = event.clientY;
    const pointerId = event.pointerId;
    let width = placement.width, height = placement.height;
    panel.draggable = false;
    const move = (next) => {
      if (next.pointerId !== pointerId) return;
      width = Math.max(1, Math.min(Number(screen.grid_columns || 4) - placement.column, placement.width + Math.round((next.clientX - startX) / stepX)));
      height = Math.max(1, Math.min(8, placement.height + Math.round((next.clientY - startY) / stepY)));
      panel.style.gridColumn = `${placement.column + 1}/span ${width}`;
      panel.style.gridRow = `${placement.row + 1}/span ${height}`;
    };
    const end = (next) => {
      if (next.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (next.type !== "pointercancel" && (width !== placement.width || height !== placement.height)) {
        this._rememberGridLayout(screen);
        Object.assign(section, {column_span:width, row_span:height});
      }
      this._render();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  _onDragStart(event) {
    const library = event.target.closest("[data-library-entity],[data-library-panel]");
    if (library) {
      event.dataTransfer.effectAllowed = "copy";
      event.dataTransfer.setData("application/x-butler-library",JSON.stringify({entityId:library.dataset.libraryEntity,type:library.dataset.libraryPanel,screen:Number(library.dataset.screen)}));return;
    }
    const card = event.target.closest("[data-binding-card]");
    if (card) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-butler-binding",JSON.stringify({screen:Number(card.dataset.screen),section:Number(card.dataset.section),binding:Number(card.dataset.binding)}));return;
    }
    const panel = event.target.closest("[data-panel-drag]");
    if (!panel) return;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-butler-panel",JSON.stringify({screen:Number(panel.dataset.panelScreen),id:panel.dataset.panelId}));
  }

  _onDragOver(event) {
    if (event.target.closest("[data-drop-panel], .canvas-cell:not(:disabled)")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = [...event.dataTransfer.types].includes("application/x-butler-library") ? "copy" : "move";
      return;
    }
    if (event.target.closest("[data-drop-section]")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = [...event.dataTransfer.types].includes("application/x-butler-library") ? "copy" : "move";
    }
  }

  _onDrop(event) {
    const libraryData = event.dataTransfer.getData("application/x-butler-library");
    if (libraryData) {
      event.preventDefault();
      const item = JSON.parse(libraryData), cell = event.target.closest(".canvas-cell"), panel = event.target.closest("[data-drop-section]");
      const screenIndex = Number(cell?.dataset.screen ?? panel?.dataset.dropScreen);
      if (!Number.isInteger(screenIndex) || !editingLayout(this, screenIndex)) return;
      if (item.entityId) this._addCanvasEntity(screenIndex,panel ? Number(panel.dataset.dropSection) : -1,item.entityId,cell ? {column:Number(cell.dataset.gridColumn),row:Number(cell.dataset.gridRow)} : null);
      else if (item.type && cell) {
        const screen = editingLayout(this, screenIndex), count = screen.sections.length;
        this._addFreeformSection(screenIndex,item.type);
        if (screen.sections.length > count) Object.assign(screen.sections[screen.sections.length - 1],{grid_column:Number(cell.dataset.gridColumn),grid_row:Number(cell.dataset.gridRow)});
      }
      this._render();return;
    }
    const cell = event.target.closest(".canvas-cell:not(:disabled)");
    const movingCard = event.dataTransfer.getData("application/x-butler-binding");
    if (cell && movingCard) {
      event.preventDefault();
      const source = JSON.parse(movingCard), index = Number(cell.dataset.screen), screen = editingLayout(this, index);
      const count = screen.sections.length;
      this._addFreeformSection(index,"entity_controls");
      if (screen.sections.length === count) { this._message = "This screen has 20 panels.";this._render();return; }
      const section = screen.sections[screen.sections.length - 1];
      Object.assign(section,{grid_column:Number(cell.dataset.gridColumn),grid_row:Number(cell.dataset.gridRow)});
      if (!this._moveCanvasBinding(source,index,screen.sections.length - 1)) screen.sections.pop();
      this._render();return;
    }
    const encodedPanel = event.dataTransfer.getData("application/x-butler-panel");
    if (cell && encodedPanel) {
      event.preventDefault();
      const source = JSON.parse(encodedPanel);
      if (source.screen !== Number(cell.dataset.screen)) return;
      const section = editingLayout(this, source.screen)?.sections.find((section) => section.section_id === source.id);
      if (!section) return;
      this._rememberGridLayout(editingLayout(this, source.screen));
      Object.assign(section, {grid_column:Number(cell.dataset.gridColumn), grid_row:Number(cell.dataset.gridRow)});
      this._activeSectionSlot = section.slot;
      this._render();
      return;
    }
    const destinationPanel = event.target.closest("[data-drop-panel]");
    const panelEncoded = event.dataTransfer.getData("application/x-butler-panel");
    if (destinationPanel && panelEncoded) {
      event.preventDefault();
      const source = JSON.parse(panelEncoded);
      const sourceScreen = editingLayout(this, source.screen);
      const destinationScreenIndex = Number(destinationPanel.dataset.panelScreen);
      if (sourceScreen !== editingLayout(this, destinationScreenIndex)) return;
      const sourceIndex = sourceScreen.sections.findIndex((section) => section.section_id === source.id);
      const destinationIndex = sourceScreen.sections.findIndex((section) => section.section_id === destinationPanel.dataset.dropPanel);
      if (sourceIndex < 0 || destinationIndex < 0 || sourceIndex === destinationIndex) return;
      const sourceSection = sourceScreen.sections[sourceIndex];
      const destinationSection = sourceScreen.sections[destinationIndex];
      if (sourceScreen.composition === "freeform_grid") {
        this._rememberGridLayout(sourceScreen);
        const positions = dashboardGridPlacements(sourceScreen);
        const from = positions[sourceIndex], to = positions[destinationIndex];
        Object.assign(sourceSection, {grid_column:to.column + 1, grid_row:Math.min(40, to.row + 1)});
        Object.assign(destinationSection, {grid_column:from.column + 1, grid_row:Math.min(40, from.row + 1)});
        this._activeSectionSlot = sourceSection.slot;
      } else {
        [sourceSection.slot, destinationSection.slot] = [destinationSection.slot, sourceSection.slot];
        this._activeSectionSlot = sourceSection.slot;
      }
      this._render();
      return;
    }
    const destination = event.target.closest("[data-drop-section]");
    const encoded = event.dataTransfer.getData("application/x-butler-binding");
    if (!destination || !encoded) return;
    event.preventDefault();
    const source = JSON.parse(encoded);
    const targetCard = event.target.closest("[data-binding-card]");
    this._moveCanvasBinding(source,Number(destination.dataset.dropScreen),Number(destination.dataset.dropSection),targetCard ? Number(targetCard.dataset.binding) : null);
    this._render();
  }

  _resetAction(action, type) {
    const gesture = action.gesture || "tap";
    const presentation = Object.fromEntries(["name", "icon", "icon_height", "role"].filter((key) => action[key] !== undefined).map((key) => [key, action[key]]));
    Object.keys(action).forEach((key) => delete action[key]);
    Object.assign(action, presentation);
    action.gesture = gesture;
    action.type = type;
    if (type === "navigate") {
      action.target_id = this._draft.default_screen_id;
    } else if (type === "call_service") {
      action.domain = "homeassistant";
      action.service = "toggle";
    } else if (type === "activate") {
      action.target_id = Object.keys(this._hass.states || {}).find((entityId) => /^(scene|script|automation)\./.test(entityId)) || "scene.none";
    } else {
      action.target_id = Object.keys(this._hass.states || {})[0] || "sensor.none";
    }
  }

  async _importLovelace() {
    const path = this._lovelaceDashboardPath || this.shadowRoot.querySelector("#lovelace-dashboard")?.value;
    if (!path) return;
    this._message = "Reading Home Assistant dashboard...";
    this._render();
    try {
      const config = await this._readLovelaceConfig(path);
      const panel = this._hass.panels?.[path];
      const usedScreenIds = new Set();
      const screens = (config.views || []).slice(0, 20).map((view, index) => {
        let screenId = index === 0 ? "home" : slug(view.path || view.title || `screen_${index + 1}`) || `screen_${index + 1}`;
        while (usedScreenIds.has(screenId)) screenId = `${screenId}_${index + 1}`;
        usedScreenIds.add(screenId);
        return this._screenFromLovelaceView(view, screenId, index === 0);
      });
      if (!screens.length) throw new Error("This dashboard has no views to import.");
      const dashboardName = panel?.title || config.title || label(path);
      this._draft = {
        schema_version: 1,
        profile_id: `ha_${slug(path)}_${Date.now()}`,
        name: `${dashboardName} Butler`.slice(0, 100),
        default_screen_id: screens[0].screen_id,
        screens,
      };
      this._draft.screens.forEach((screen) => {
        this._ensureScreenSections(screen);
        screen.sections.forEach((section) => {
          const entityIds = section.bindings.filter((binding) => binding.kind === "entity").map((binding) => binding.target_id);
          this._syncDefaultPopupActions(section, entityIds);
        });
      });
      this._ensureHomeSidebarBlueprint(this._draft.screens[0]);
      this._selectedId = null;
      this._activeWorkspace = "screens";
      const mappedEntities = screens.reduce((total, screen) => total + screen.sections.reduce((screenTotal, section) => screenTotal + section.bindings.length, 0), 0);
      const emptyViews = screens.filter((screen) => screen.sections.every((section) => section.bindings.length === 0)).length;
      this._message = `Created an unsaved draft from ${dashboardName}: ${mappedEntities} entities mapped${emptyViews ? `, ${emptyViews} view${emptyViews === 1 ? "" : "s"} need manual bindings` : ""}. Review actions, then save.`;
    } catch (error) {
      this._message = error?.message || "Home Assistant dashboard could not be imported.";
    }
    this._render();
  }

  async _readLovelaceConfig(path) {
    if (this._lovelaceSource?.path === path) return this._lovelaceSource.config;
    const request = { type: "lovelace/config" };
    if (path !== "lovelace") request.url_path = path;
    const config = await this._hass.callWS(request);
    this._lovelaceDashboardPath = path;
    this._lovelaceSource = { path, config };
    return config;
  }

  async _loadLovelacePages() {
    const path = this._lovelaceDashboardPath || this.shadowRoot.querySelector("#lovelace-dashboard")?.value;
    if (!path) return;
    this._message = "Reading dashboard pages...";
    this._render();
    try {
      const config = await this._readLovelaceConfig(path);
      if (!(config.views || []).length) throw new Error("This dashboard has no pages to import.");
      this._lovelaceViewIndex = Math.min(this._lovelaceViewIndex, config.views.length - 1);
      this._message = `Choose one of ${config.views.length} pages to add or replace.`;
    } catch (error) {
      this._message = error?.message || "Dashboard pages could not be loaded.";
    }
    this._render();
  }

  async _importLovelacePage() {
    if (!this._draft || !this._lovelaceSource) return;
    const view = this._lovelaceSource.config.views?.[this._lovelaceViewIndex];
    if (!view) return;
    const replacing = this._lovelaceImportMode === "replace";
    const targetId = this.shadowRoot.querySelector("#lovelace-target-screen")?.value;
    const targetIndex = replacing ? this._draft.screens.findIndex((screen) => screen.screen_id === targetId) : -1;
    if (replacing && targetIndex < 0) return;
    if (!replacing && this._draft.screens.length >= 20) {
      this._message = "This profile already has the maximum of 20 screens. Replace an existing screen instead.";
      this._render();
      return;
    }
    const usedIds = new Set(this._draft.screens.map((screen) => screen.screen_id));
    const baseId = slug(view.path || view.title || "imported_page") || "imported_page";
    let screenId = replacing ? targetId : baseId;
    for (let suffix = 2; usedIds.has(screenId) && !replacing; suffix += 1) screenId = `${baseId}_${suffix}`;
    const screen = this._screenFromLovelaceView(view, screenId, screenId === "home");
    this._ensureScreenSections(screen);
    screen.sections.forEach((section) => {
      const entityIds = section.bindings.filter((binding) => binding.kind === "entity").map((binding) => binding.target_id);
      this._syncDefaultPopupActions(section, entityIds);
    });
    if (replacing) this._draft.screens[targetIndex] = screen;
    else this._draft.screens.push(screen);
    if (screenId === "home") this._ensureHomeSidebarBlueprint(screen);
    const linkedFromHome = replacing || screenId === "home" || this._addHomeNavigation(screenId);
    this._activeScreenId = screenId;
    this._activeWorkspace = "screens";
    this._message = `${screen.title} ${replacing ? "replaced" : "added"}. ${linkedFromHome ? "Review it, then save the profile." : "Both Home menus are full; remove or replace a screen, or add navigation manually before saving."}`;
    this._render();
  }

  _screenFromLovelaceView(view, screenId, isHome) {
    const entityIds = [...this._entitiesFromLovelace(view)].filter((entityId) => this._hass.states?.[entityId]).slice(0, 100);
    const bindings = (ids) => ids.map((target_id) => ({ kind: "entity", target_id }));
    const title = String(view.title || label(screenId)).slice(0, 80);
    if (!isHome) {
      const presentation = this._lovelacePresentation(view);
      const importedBindings = presentation.bindings.length ? presentation.bindings : bindings(entityIds);
      return {
        screen_id: screenId,
        title,
        composition: "full_page",
        sections: [{
          section_id: `${screenId}_content`,
          type: this._sectionTypeForEntities(importedBindings.map((binding) => binding.target_id)),
          slot: "full_page",
          title,
          bindings: importedBindings,
          actions: presentation.actions,
        }],
      };
    }
    const calendarIds = entityIds.filter((entityId) => entityId.startsWith("calendar."));
    const mediaIds = entityIds.filter((entityId) => entityId.startsWith("media_player."));
    const overviewIds = entityIds.filter((entityId) => !calendarIds.includes(entityId) && !mediaIds.includes(entityId));
    return {
      screen_id: screenId,
      title,
      composition: "radial_command_overview",
      command_layout: "orbital",
      sections: [
        { section_id: "home_overview", type: "entity_controls", slot: "overview", title: view.title || "Home Overview", bindings: bindings(overviewIds) },
        { section_id: "home_left_menu", type: "orbital_menu", slot: "left_menu", bindings: [], actions: [] },
        { section_id: "home_reactor", type: "entity_controls", slot: "reactor", bindings: [], actions: [] },
        { section_id: "home_right_menu", type: "orbital_menu", slot: "right_menu", bindings: [], actions: [] },
        ...(mediaIds.length ? [{ section_id: "home_media", type: "media", slot: "media", bindings: bindings(mediaIds) }] : []),
        ...(calendarIds.length ? [{ section_id: "home_events", type: "events", slot: "events", bindings: bindings(calendarIds) }] : []),
      ],
    };
  }

  _lovelacePresentation(view) {
    const bindings = [];
    const actions = [];
    const seen = new Set();
    const heading = (card) => {
      if (card?.type !== "markdown" || typeof card.content !== "string") return null;
      return card.content.match(/^\s*#{1,6}\s+([^\n<]+)/)?.[1]?.trim().slice(0, 100) || null;
    };
    const add = (entityId, card, group, entry = card) => {
      if (typeof entityId !== "string" || !this._hass.states?.[entityId] || seen.has(entityId) || bindings.length >= 100) return;
      seen.add(entityId);
      const binding = { kind: "entity", target_id: entityId };
      const name = entry?.name || card?.name;
      const icon = entry?.icon || card?.icon;
      if (name) binding.name = String(name).slice(0, 100);
      if (typeof icon === "string" && icon.startsWith("mdi:")) binding.icon = icon.slice(0, 100);
      if (group) binding.group = group;
      if (card?.type === "button") {
        binding.display_mode = "tile";
        binding.card_width = 2;
      }
      bindings.push(binding);
      const domain = entityId.split(".", 1)[0];
      const tapAction = card?.tap_action;
      if (tapAction?.action === "more-info") actions.push({ gesture: "tap", type: "more_info", target_id: entityId });
      else if (tapAction?.action === "toggle" || (card?.type === "button" && !tapAction && ["automation", "fan", "input_boolean", "light", "switch"].includes(domain))) {
        actions.push({ gesture: "tap", type: "toggle", target_id: entityId });
      } else {
        const serviceName = tapAction?.action === "perform-action" ? tapAction.perform_action : tapAction?.action === "call-service" ? tapAction.service : null;
        if (typeof serviceName === "string" && serviceName.includes(".")) {
          const [serviceDomain, ...serviceParts] = serviceName.split(".");
          const serviceTarget = tapAction?.target?.entity_id;
          const targetId = typeof serviceTarget === "string" ? serviceTarget : Array.isArray(serviceTarget) ? serviceTarget[0] : entityId;
          actions.push({ gesture: "tap", type: "call_service", source_id: entityId, target_id: targetId, domain: serviceDomain, service: serviceParts.join("."), ...(tapAction.data ? { data: tapAction.data } : {}) });
        }
      }
    };
    const walk = (card, inheritedGroup) => {
      if (!card || typeof card !== "object") return;
      let group = card.title || inheritedGroup || null;
      if (Array.isArray(card.cards)) {
        card.cards.forEach((child) => {
          const childHeading = heading(child);
          if (childHeading) group = childHeading;
          else walk(child, group);
        });
        return;
      }
      const entityId = typeof card.entity === "string" ? card.entity : typeof card.entity_id === "string" ? card.entity_id : null;
      if (entityId) add(entityId, card, group);
      if (Array.isArray(card.entities)) card.entities.forEach((entry) => {
        const entryId = typeof entry === "string" ? entry : entry?.entity;
        add(entryId, card, group, entry);
      });
      const target = card.tap_action?.target?.entity_id;
      const targetId = Array.isArray(target) ? target[0] : target;
      if (!entityId && targetId) add(targetId, card, group);
    };
    const roots = Array.isArray(view.sections) ? view.sections : Array.isArray(view.cards) ? view.cards : [];
    roots.forEach((card) => walk(card, card.title || null));
    return { bindings, actions };
  }

  _addHomeNavigation(screenId) {
    const home = this._draft.screens.find((screen) => screen.screen_id === "home");
    const menus = home?.sections.filter((section) => ["left_menu", "right_menu"].includes(section.slot)) || [];
    if (menus.some((section) => (section.actions || []).some((action) => action.type === "navigate" && action.target_id === screenId))) return true;
    if (!menus.length) return false;
    const destination = menus.find((section) => (section.actions || []).filter((action) => action.type === "navigate").length < 5);
    if (!destination) return false;
    destination.actions ||= [];
    destination.actions.push({ gesture: "tap", type: "navigate", target_id: screenId });
    return true;
  }

  _entitiesFromLovelace(value, found = new Set()) {
    if (Array.isArray(value)) {
      value.forEach((item) => this._entitiesFromLovelace(item, found));
    } else if (value && typeof value === "object") {
      Object.entries(value).forEach(([key, item]) => {
        if ((key === "entity" || key === "entity_id") && typeof item === "string" && /^[a-z0-9_]+\.[a-z0-9_]+$/.test(item)) found.add(item);
        if (key === "entities" && Array.isArray(item)) item.forEach((entity) => {
          const entityId = typeof entity === "string" ? entity : entity?.entity;
          if (typeof entityId === "string" && /^[a-z0-9_]+\.[a-z0-9_]+$/.test(entityId)) found.add(entityId);
        });
        this._entitiesFromLovelace(item, found);
      });
    }
    return found;
  }

  _sectionTypeForEntities(entityIds) {
    const domains = new Set(entityIds.map((entityId) => entityId.split(".", 1)[0]));
    if (domains.has("camera")) return "cameras";
    if (domains.has("calendar")) return "events";
    if (domains.has("climate")) return "climate";
    if (domains.has("alarm_control_panel") || domains.has("lock")) return "security";
    if (domains.has("media_player")) return "media";
    if (domains.has("weather")) return "weather";
    return "entity_controls";
  }

  _move(items, index, direction) {
    const destination = index + direction;
    if (destination < 0 || destination >= items.length) return;
    [items[index], items[destination]] = [items[destination], items[index]];
  }

  _export() {
    const blob = new Blob([JSON.stringify(this._draft, null, 2)], { type: "application/json" });
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = `${this._draft.profile_id}.json`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  }

  _import() {
    this.shadowRoot.querySelector("#import-file").click();
  }

  _wireImport() {
    this.shadowRoot.querySelector("#import-file")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        this._draft = JSON.parse(await file.text());
        this._selectedId = null;
        this._message = "Imported profile is not saved yet.";
      } catch {
        this._message = "Import is not valid JSON.";
      }
      this._render();
    });
  }

  _styles() {
    return `
      .dashboard-start{display:grid;grid-template-columns:minmax(240px,1fr) auto;align-items:end;gap:12px;max-width:900px;padding:16px;border:1px solid #267680;background:#071014}.dashboard-start label{margin:0}.dashboard-start select{margin-top:6px}.dashboard-start button{display:flex;align-items:center;justify-content:center;gap:8px;min-width:220px}.dashboard-start button ha-icon{--mdc-icon-size:18px}.dashboard-start>small{grid-column:1/-1;color:var(--muted)}@container(max-width:600px){.dashboard-start{grid-template-columns:1fr}.dashboard-start button{min-width:0}}
      .more-back{margin:0 0 10px}.more-option{display:grid;grid-template-columns:24px minmax(0,1fr) 20px;align-items:center;gap:10px;min-height:64px;text-align:left}.more-option>ha-icon{color:var(--cyan);--mdc-icon-size:20px}.more-option span strong,.more-option span small{display:block}.more-option span small{margin-top:4px;color:var(--muted);font-size:8px}
      .panel-dimensions{display:flex;gap:5px;align-items:center;padding-right:5px}.panel-dimension{display:grid;gap:2px;min-width:48px}.panel-dimension span{color:var(--muted);font-size:6px}.panel-dimension select{min-height:28px;padding:3px;font-size:8px}.tile-appearance-settings{grid-column:1/-1;border:1px solid #17434a;padding:8px}.tile-appearance-settings summary{cursor:pointer;color:var(--cyan);font-size:8px}.tile-appearance-fields{display:grid;grid-template-columns:repeat(3,minmax(80px,1fr));gap:8px;padding-top:8px}.tile-appearance-fields label{display:grid;gap:4px;font-size:8px}.tile-appearance-fields select{min-height:30px}
      .backend-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid #143c42}.backend-row span strong,.backend-row span small{display:block}.backend-row span strong{font-size:9px}.backend-row span small{margin-top:2px;color:var(--muted);font-size:7px}.backend-configure{padding:6px 8px;border:1px solid var(--cyan);color:var(--cyan);font-size:8px;text-decoration:none}.entity-picker-option.selected{border-color:var(--cyan);background:#0b2a2f;color:var(--cyan)}.picker-done{display:block;width:calc(100% - 32px);margin:12px 16px 16px}
      .form-config-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:7px;margin:8px 0 12px;padding:9px;border:1px solid #17434a;background:#061014}.form-config-grid label{min-width:0;margin:0}.form-config-grid label span{display:block;margin-bottom:4px;color:var(--muted);font-size:7px}.form-config-grid input,.form-config-grid select{min-height:30px;padding:5px;font-size:8px}.form-config-grid input[type=color]{padding:2px}.config-heading{display:block;margin:9px 0 6px;color:var(--cyan);font-size:8px}.popup-settings{margin:0 0 8px}.popup-settings summary{cursor:pointer;color:var(--muted);font-size:8px}.action-list{display:grid;gap:7px}.calendar-form .action-row{grid-template-columns:110px 80px 110px minmax(100px,1fr) minmax(220px,2fr) 38px}
      .form-builder-help,.form-builder-action{display:grid;gap:6px;margin:8px 0;padding:10px;border:1px solid #17434a;background:#061014}.form-builder-help strong,.form-builder-action strong{color:var(--cyan);font-size:9px}.form-builder-help span,.form-builder-action p{margin:0;color:var(--muted);font-size:8px;line-height:1.5}.form-builder-help a,.form-builder-action a{color:var(--cyan);font-size:8px}.form-builder-action label{margin:2px 0 0}.form-builder-action label span{display:block;margin-bottom:4px;font-size:7px}.form-builder-action input,.form-builder-action select{min-height:32px;padding:6px;font-size:9px}
      .quick-command-list{display:grid;gap:10px;overflow:auto}.quick-command-row{position:relative;display:grid;grid-template-columns:1fr;gap:8px;padding:10px 42px 10px 10px;border:1px solid #245c63;background:#0a1d22}.quick-command-row label{min-width:0;margin:0}.quick-command-row label span{display:block;margin-bottom:4px;color:var(--muted);font-size:7px}.quick-command-row input{min-width:0;min-height:32px;padding:6px;font-size:9px}.quick-command-row>.danger{position:absolute;top:10px;right:8px;width:28px;min-height:28px;padding:0}.quick-command-add{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;margin-top:9px;min-height:34px;color:var(--cyan)}.quick-command-add ha-icon{--mdc-icon-size:16px}
      .icon-picker-button{display:grid;grid-template-columns:26px minmax(0,1fr) 22px;align-items:center;gap:8px;width:100%;text-align:left}.icon-picker-button ha-icon{color:var(--cyan)}.icon-picker-button span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.icon-browser-modal{z-index:1100}.icon-browser-card{width:min(780px,100%)}.icon-browser-search{display:grid;grid-template-columns:24px minmax(0,1fr);align-items:center;gap:8px;margin:14px 16px 6px;padding:0 10px;border:1px solid var(--line);background:#061014}.icon-browser-search ha-icon{color:var(--cyan)}.icon-browser-search input{border:0;background:transparent}.icon-browser-count{padding:4px 16px 10px;color:var(--muted);font-size:9px}.mdi-icon-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(105px,1fr));gap:6px;max-height:55vh;overflow:auto;padding:0 16px 16px}.mdi-icon-option{display:grid;place-items:center;align-content:center;gap:6px;min-height:78px;padding:7px}.mdi-icon-option ha-icon{color:var(--cyan);--mdc-icon-size:28px}.mdi-icon-option span{width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted);font-size:8px;text-align:center}
      .editor-save-bar{position:sticky;top:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px;background:#0b2029;border:1px solid #347883;margin-bottom:16px}.editor-save-bar span{display:flex;flex-wrap:wrap;gap:6px}.editor-save-bar small{flex-basis:100%}.page-layout-options{margin:12px 0;padding:12px;border:1px solid var(--line)}.page-layout-options>summary{cursor:pointer;color:var(--cyan);padding:8px}.simple-panel-controls{display:flex;flex-wrap:wrap;align-items:end;gap:12px;padding:16px;margin:12px 0;background:#0b2029;border:1px solid #347883}.simple-panel-controls label{flex:1 1 150px;min-width:0;margin:0}.simple-panel-controls select{margin-top:6px}.simple-panel-controls p{flex-basis:100%;font-size:11px;color:var(--muted);line-height:1.5;margin:0}.panel-step-buttons,.card-order-buttons{display:flex;gap:6px}.panel-step-buttons button{min-width:42px;min-height:42px}.card-order-buttons{flex-wrap:wrap}.simple-panel-controls button:focus-visible,.simple-panel-controls select:focus-visible{outline:2px solid var(--cyan);outline-offset:3px}
      .home-sidebar-blueprint .slot-heading>span strong,.home-sidebar-blueprint .slot-heading>span small{display:block}.home-sidebar-blueprint .slot-heading>span small{margin-top:2px;color:var(--muted);font-size:7px}.sidebar-blueprint-list{display:grid;gap:7px}.sidebar-blueprint-row{display:grid;grid-template-columns:24px minmax(100px,1fr) repeat(4,30px);gap:5px;align-items:center;padding:6px;border:1px solid #245c63;background:#0a1d22}.sidebar-position{display:grid;place-items:center;min-height:30px;border:1px solid #267680;color:var(--cyan);font-size:9px}.sidebar-blueprint-row select{min-height:30px;padding:4px;font-size:9px}.sidebar-blueprint-row button{width:30px;min-height:30px;padding:0}.sidebar-blueprint-empty{display:grid;place-items:center;min-height:82px;border:1px dashed #28626a;color:var(--muted);font-size:9px;text-align:center}
      :host{display:block;min-height:100vh;container-type:inline-size;background:#050b0e;color:#d8f7f7;font-family:"Share Tech Mono","IBM Plex Mono",monospace;--cyan:#45e8e8;--line:#1d6870;--panel:#0a1519;--muted:#77999d}*{box-sizing:border-box}main{min-height:100vh;background-image:linear-gradient(rgba(69,232,232,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(69,232,232,.035) 1px,transparent 1px);background-size:42px 42px;padding:28px}header{display:flex;align-items:end;justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:16px;margin-bottom:18px}h1,h2,p{margin:0}h1{font-size:28px;font-weight:400;color:var(--cyan)}h2{font-size:13px;color:var(--cyan);margin:22px 0 10px}.eyebrow,label{display:block;color:var(--muted);font-size:10px;margin-bottom:6px}.workspace{display:grid;grid-template-columns:260px minmax(0,1fr);gap:18px}aside,.screen-card,.preview{background:rgba(10,21,25,.94);border:1px solid var(--line);padding:16px}select,input,button{font:inherit;color:#d8f7f7;background:#081115;border:1px solid var(--line);min-height:38px;padding:8px}select,input{width:100%}button{cursor:pointer}button:hover:not(:disabled){border-color:var(--cyan);color:var(--cyan)}button:disabled{opacity:.35;cursor:not-allowed}.primary{background:var(--cyan);color:#021012;border-color:var(--cyan)}.danger{color:#ff8181}.header-actions,.button-row,.profile-bar,.screen-head,.section-row{display:flex;gap:8px;align-items:end}.button-row{margin-top:8px}.button-row>*{flex:1}.notice{padding:10px 14px;border-left:3px solid var(--cyan);background:#0b1d21;margin-bottom:16px}.profile-bar{padding:14px;background:#071014;border:1px solid var(--line);margin-bottom:14px}.field{min-width:150px}.grow,.bindings{flex:1}.screen-card{margin-bottom:12px}.screen-head{padding-bottom:12px;border-bottom:1px solid #143c42}.index{font-size:22px;color:var(--cyan);align-self:center}.section-list{display:grid;gap:8px;margin:12px 0}.section-row{background:#071115;border-left:2px solid var(--cyan);padding:10px}.trace{width:14px;height:1px;background:var(--cyan);box-shadow:0 0 8px var(--cyan)}.icon{min-width:38px}.add{width:100%;border-style:dashed}.add.compact{width:auto}.action-count,small{font-size:10px;color:var(--muted)}.assignments p{color:var(--muted);font-size:11px}.display{display:grid;gap:8px;margin-bottom:12px}.display span{display:flex;flex-direction:column}.preview{margin-top:18px}.preview-stage{height:360px;margin-top:14px;padding:10px;display:grid;gap:8px;border:1px solid var(--line);background:#03090b}.preview-stage.radial_command_overview{grid-template-columns:17fr 19fr 28fr 19fr 20fr;grid-template-rows:1fr;grid-template-areas:"overview left_menu reactor right_menu media_events"}.preview-stage.security_camera_board{grid-template-columns:1fr 1.8fr 1fr;grid-template-rows:1fr 1fr;grid-template-areas:"status camera_primary controls" "events camera_grid controls"}.preview-stage.focused_control{grid-template-columns:1fr 1.7fr 1fr;grid-template-rows:1fr auto;grid-template-areas:"left_instrument core right_instrument" "footer footer footer"}.preview-slot{border:1px solid #267680;background:rgba(24,72,78,.35);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;min-width:0}.preview-slot span,.preview-slot small{font-size:9px;color:var(--muted)}.preview-slot strong{color:var(--cyan);font-size:11px;margin:5px}.slot-overview{grid-area:overview}.slot-left_menu{grid-area:left_menu}.slot-reactor{grid-area:reactor}.slot-right_menu{grid-area:right_menu}.slot-media_events{grid-area:media_events}.slot-status{grid-area:status}.slot-camera_primary{grid-area:camera_primary}.slot-camera_grid{grid-area:camera_grid}.slot-controls{grid-area:controls}.slot-events{grid-area:events}.slot-left_instrument{grid-area:left_instrument}.slot-core{grid-area:core}.slot-right_instrument{grid-area:right_instrument}.slot-footer{grid-area:footer}ha-selector{display:block;min-width:260px}@container(max-width:1100px){.section-row{flex-wrap:wrap}.section-row .field{min-width:calc(50% - 8px)}.section-row .bindings{min-width:100%}}@container(max-width:760px){main{padding:12px}.workspace{grid-template-columns:1fr}.profile-bar,.screen-head,.section-row{flex-wrap:wrap}.field,.bindings{min-width:100%}.preview-stage{height:280px;overflow:auto}.header-actions{align-self:start}}
      main{container-type:inline-size}.editor{min-width:0}ha-selector{width:100%;min-width:0}
      .profile-choices{display:grid;gap:6px}.profile-choice{display:grid;grid-template-columns:20px minmax(0,1fr);align-items:center;gap:7px;width:100%;min-height:36px;padding:7px 9px;text-align:left}.profile-choice ha-icon{color:var(--muted);--mdc-icon-size:17px}.profile-choice span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.profile-choice.selected{border-color:var(--cyan);background:#0b2024;color:var(--cyan)}.profile-choice.selected ha-icon{color:var(--cyan)}.profile-select-fallback{margin-top:8px}.profile-select-fallback summary{cursor:pointer;color:var(--muted);font-size:8px}.profile-select-fallback select{margin-top:6px}.dashboard-import{margin-top:22px;padding-top:2px;border-top:1px solid #143c42}.dashboard-import select{margin-bottom:8px}.dashboard-import button{width:100%}.section-block{background:#071115;border-left:2px solid var(--cyan);padding:10px}.section-block .section-row{background:transparent;border:0;padding:0}.selected-entities{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}.selected-entities span{max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:4px 7px;border:1px solid #267680;background:#0b2024;color:#bdeff0;font-size:10px}.selected-entities em,.actions p{color:var(--muted);font-size:10px;font-style:normal}.actions{margin-top:10px;padding-top:10px;border-top:1px solid #143c42}.actions-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:7px}.actions-head label{margin:0}.actions-head button{min-height:30px;padding:4px 8px}.action-row{display:grid;grid-template-columns:90px 140px minmax(220px,1fr) 38px;gap:8px;align-items:center;margin-top:7px}.action-row select,.action-row input{min-height:36px}.action-target{display:flex;gap:6px;min-width:0}.action-target>*{flex:1;min-width:0}@container(max-width:760px){.action-row{grid-template-columns:1fr 1fr 38px}.action-target{grid-column:1/3}.section-block .section-row .field{min-width:100%}}
      .layout-label{margin-top:16px}.layout-choices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:7px 0 14px}.layout-choice{display:grid;grid-template-columns:82px 1fr;grid-template-rows:auto auto;text-align:left;gap:2px 10px;min-height:92px;align-items:center}.layout-choice.selected{border-color:var(--cyan);background:#0b2024;box-shadow:inset 0 0 0 1px var(--cyan)}.layout-choice strong{color:var(--cyan);font-size:12px}.layout-choice small{color:var(--muted);font-size:9px;line-height:1.35}.mini-layout{grid-row:1/3;display:grid;width:82px;height:62px;gap:3px}.mini-layout i{display:block;border:1px solid #267680;background:#10282d}.mini-layout.radial_command_overview,.mini-layout.security_camera_board{grid-template-columns:repeat(5,1fr)}.mini-layout.focused_control{grid-template-columns:1fr 1.4fr 1fr;grid-template-rows:1fr 12px}.mini-layout.focused_control .slot-footer{grid-column:1/4}.slot-editor,.slot-editor.radial_command_overview,.slot-editor.security_camera_board,.slot-editor.focused_control{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:10px;margin-top:10px}.slot-editor>.section-block,.slot-editor.focused_control>.slot-footer{grid-area:auto;grid-column:auto;grid-row:auto;min-width:0;border:1px solid var(--line);border-top:3px solid var(--cyan);padding:12px}.slot-heading{display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:10px}.slot-heading strong{color:var(--cyan);font-size:11px}.slot-heading span{color:var(--muted);font-size:8px;text-align:right}.slot-editor .section-row{display:block}.slot-editor .section-kind{min-width:0;margin-bottom:9px}.slot-editor .bindings{min-width:0}.slot-editor .selected-entities{max-height:86px;overflow:auto}.slot-editor .selected-entities span{max-width:100%}.actions summary{cursor:pointer;color:var(--muted);font-size:9px}.actions-head{gap:10px;margin-top:8px}.actions-head span{color:var(--muted);font-size:9px}.actions-head button{flex:none}@container(max-width:900px){.layout-choices{grid-template-columns:1fr}.layout-choice{grid-template-columns:92px 1fr}}
      .slot-editor,.slot-editor.radial_command_overview,.slot-editor.security_camera_board,.slot-editor.focused_control{display:grid;gap:10px;min-height:520px;padding:12px;background:rgba(2,10,13,.82);border:1px solid #143c42;background-image:linear-gradient(rgba(69,232,232,.025) 1px,transparent 1px),linear-gradient(90deg,rgba(69,232,232,.025) 1px,transparent 1px);background-size:30px 30px}
      .slot-editor.radial_command_overview{grid-template-columns:1fr 1fr 1.35fr 1fr;grid-template-rows:1fr 1fr;grid-template-areas:"overview overview reactor media" "left_menu right_menu reactor events"}
      .slot-editor.security_camera_board{grid-template-columns:.8fr 1.65fr 1fr;grid-template-rows:1.15fr .85fr;grid-template-areas:"status camera_primary controls" "events camera_grid controls"}
      .slot-editor.focused_control{grid-template-columns:1fr 1.5fr 1fr;grid-template-rows:1fr .58fr;grid-template-areas:"left_instrument core right_instrument" "left_instrument core footer"}
      .slot-editor>.section-block,.slot-editor.focused_control>.slot-footer{grid-column:auto;grid-row:auto;min-width:0;min-height:150px;padding:10px;border:1px solid var(--line);border-top:3px solid var(--cyan);background:rgba(7,17,21,.92);overflow:hidden}
      .slot-editor .slot-overview{grid-area:overview}.slot-editor .slot-left_menu{grid-area:left_menu}.slot-editor .slot-reactor{grid-area:reactor}.slot-editor .slot-right_menu{grid-area:right_menu}.slot-editor .slot-media{grid-area:media}.slot-editor .slot-status{grid-area:status}.slot-editor .slot-camera_primary{grid-area:camera_primary}.slot-editor .slot-camera_grid{grid-area:camera_grid}.slot-editor .slot-controls{grid-area:controls}.slot-editor .slot-events{grid-area:events}.slot-editor .slot-left_instrument{grid-area:left_instrument}.slot-editor .slot-core{grid-area:core}.slot-editor .slot-right_instrument{grid-area:right_instrument}.slot-editor .slot-footer{grid-area:footer}.slot-editor>.panel-full-height{grid-row:1/-1!important}
      .entity-canvas{display:grid;gap:7px;align-content:start;min-height:66px}.drop-empty{display:grid;place-items:center;min-height:72px;border:1px dashed #28626a;color:var(--muted);font-size:10px}.entity-card{position:relative;display:grid;grid-template-columns:18px 30px minmax(0,1fr) 26px;align-items:center;gap:7px;padding:8px;background:#0b2024;border:1px solid #245c63;cursor:grab}.entity-card:active{cursor:grabbing}.entity-card.dragging{opacity:.45}.entity-card ha-icon{color:var(--cyan);--mdc-icon-size:24px}.drag-handle{color:#5da2a8;font-size:18px}.entity-copy{min-width:0}.entity-copy strong,.entity-copy small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.entity-copy strong{font-size:10px;color:#d8f7f7}.entity-copy small{font-size:9px;color:#7fbfc3;margin-top:2px}.remove-card{min-height:26px;width:26px;padding:0;color:#ff8181}.card-options{grid-column:2/5;display:grid;grid-template-columns:minmax(120px,1fr) auto;gap:8px;align-items:end;padding-top:6px;border-top:1px solid #173f44}.card-options label{margin:0;font-size:8px}.card-options input{min-height:30px;padding:5px;margin-top:3px}.toggle-option{display:flex!important;align-items:center;gap:6px;padding:7px 5px;color:#bdeff0}.toggle-option input{width:18px;min-height:18px;margin:0}.add-entity{margin-top:9px;padding-top:9px;border-top:1px dashed #245c63}.slot-settings,.actions{margin-top:8px}.slot-settings summary,.actions summary{cursor:pointer;color:var(--muted);font-size:9px}.slot-settings .field{margin-top:8px;min-width:0}
      @container(max-width:1050px){.layout-choices{grid-template-columns:1fr}.slot-editor,.slot-editor.radial_command_overview,.slot-editor.security_camera_board,.slot-editor.focused_control{grid-template-columns:1fr;grid-template-rows:auto;grid-template-areas:none;min-height:0}.slot-editor>.section-block,.slot-editor.focused_control>.slot-footer{grid-area:auto}.entity-card{grid-template-columns:18px 30px minmax(0,1fr) 26px}.workspace{grid-template-columns:220px minmax(0,1fr)}}
      @container(max-width:700px){main{padding:12px}.workspace{grid-template-columns:1fr}.profile-bar,.screen-head{flex-wrap:wrap}.card-options{grid-template-columns:1fr}.toggle-option{justify-content:flex-start}}
      .attribute-summary{color:var(--cyan)!important}.attribute-picker{margin-top:14px;padding-top:12px;border-top:1px solid #17434a}.attribute-picker h3{margin:0;color:var(--cyan);font-size:11px}.attribute-picker>p{margin:4px 0 9px;color:var(--muted);font-size:9px}.attribute-options{display:grid;grid-template-columns:1fr 1fr;gap:6px;max-height:250px;overflow:auto}.attribute-option{display:grid!important;grid-template-columns:20px minmax(0,1fr);grid-template-rows:auto auto;gap:1px 7px;margin:0!important;padding:7px;border:1px solid #245c63;background:#071115}.attribute-option input{grid-row:1/3;width:16px;min-height:16px;margin:0;align-self:center}.attribute-option span{color:#d8f7f7;font-size:9px}.attribute-option small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted);font-size:8px}
      .screen-tabs{display:flex;gap:6px;align-items:center;overflow-x:auto;padding:8px 0 12px}.screen-tab,.add-screen-tab{min-height:36px;white-space:nowrap}.screen-tab.selected{background:var(--cyan);border-color:var(--cyan);color:#021012}.add-screen-tab{width:38px;padding:0;font-size:20px;color:var(--cyan)}
      .mini-layout.full_page{grid-template-columns:1fr}.mini-layout.freeform_grid{grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(2,1fr)}.mini-layout.freeform_grid .slot-panel-a{grid-column:span 2}.screen-card{padding:14px}.canvas-toolbar{background:#071014;padding:10px;border:1px solid #143c42}.canvas-toolbar .field{max-width:440px}.layout-choices{margin-bottom:12px}.layout-choice{border-width:1px}.layout-choice.selected{box-shadow:inset 4px 0 0 var(--cyan)}
      .slot-editor>.section-block{display:flex;flex-direction:column}.slot-heading{min-height:44px;margin:0 0 8px;padding-bottom:7px;border-bottom:1px solid #17434a}.slot-heading label{min-width:0;flex:1;margin:0}.slot-heading label span{display:block;margin-bottom:3px;color:var(--muted);font-size:7px;text-align:left}.slot-heading label input{min-height:28px;padding:4px 6px;color:var(--cyan);font-size:10px}.region-add{width:28px;min-height:28px;padding:0;border-color:#267680;color:var(--cyan);font-size:18px}.panel-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:7px;margin:12px 0 4px;padding:9px;border:1px solid #143c42;background:#071014}.panel-toolbar strong{margin-right:4px;color:var(--cyan);font-size:9px}.panel-toolbar button{display:flex;align-items:center;gap:5px;min-height:32px;padding:5px 8px;font-size:8px}.panel-toolbar button ha-icon{--mdc-icon-size:15px}.panel-toolbar small{color:var(--muted);font-size:8px}.panel-controls{display:flex;gap:5px}.panel-controls button{min-height:28px;padding:3px 6px}.panel-height{display:flex;align-items:center;gap:4px;color:var(--muted);font-size:7px}.panel-height.selected{border-color:var(--cyan);color:var(--cyan);background:#0b2024}.panel-height ha-icon,.panel-controls .icon ha-icon{--mdc-icon-size:15px}.panel-controls .icon{width:28px}.empty-panels{display:grid;place-items:center;grid-column:1/-1;min-height:220px;color:var(--muted);border:1px dashed #28626a}
      .entity-canvas{flex:1}.entity-card{grid-template-columns:17px 28px minmax(0,1fr) auto auto 30px;padding:7px;gap:7px}.entity-card ha-icon{--mdc-icon-size:22px}.entity-copy strong{font-size:10px}.tap-mode{color:#73b7bb;font-size:7px;border:1px solid #245c63;padding:3px 5px}.card-settings,.live-toggle{display:grid;place-items:center;width:30px;min-height:30px;padding:0}.card-settings ha-icon,.live-toggle ha-icon{--mdc-icon-size:17px}.live-toggle.is-on{color:#021012;background:var(--cyan);border-color:var(--cyan)}.drop-empty{width:100%;min-height:92px;border:1px dashed #28626a;background:transparent;color:var(--muted);display:grid;place-items:center;align-content:center;gap:7px}.drop-empty ha-icon{color:var(--cyan);--mdc-icon-size:28px}.slot-camera_primary .drop-empty{min-height:180px}.slot-reactor .drop-empty,.slot-core .drop-empty{border-radius:50%;width:min(180px,80%);aspect-ratio:1;justify-self:center;align-self:center;background:radial-gradient(circle,rgba(69,232,232,.12),transparent 62%)}
      .editor-modal{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:24px;background:rgba(0,6,8,.78);backdrop-filter:blur(4px)}.editor-modal-card{width:min(540px,100%);max-height:calc(100vh - 48px);overflow:auto;background:#09171b;border:1px solid var(--cyan);box-shadow:0 18px 70px rgba(0,0,0,.55)}.editor-modal-card>header{display:flex;align-items:center;padding:16px;margin:0;border-bottom:1px solid var(--line)}.editor-modal-card>header h2{font-size:17px;margin:2px 0 0}.editor-modal-card>header button{margin-left:auto;width:36px;min-height:36px;padding:0}.dialog-title{display:flex;align-items:center;gap:11px}.dialog-title>ha-icon{color:var(--cyan);--mdc-icon-size:30px}.dialog-copy{padding:14px 16px;color:var(--muted);font-size:11px}.editor-modal-card>[data-picker-selector]{display:block;padding:0 16px 18px}.dialog-fields{display:grid;gap:14px;padding:18px}.dialog-fields label{font-size:9px}.dialog-fields input,.dialog-fields select{margin-top:6px}.editor-modal-card>footer{display:flex;justify-content:space-between;gap:10px;padding:14px 18px;border-top:1px solid var(--line)}
      .yaml-import-card{width:min(800px,100%)}.yaml-import-card textarea{display:block;width:calc(100% - 32px);min-height:300px;margin:0 16px 14px;padding:12px;resize:vertical;border:1px solid var(--line);background:#03090b;color:#d8f7f7;font:12px/1.5 "Share Tech Mono","IBM Plex Mono",monospace}.yaml-import-card textarea:focus{outline:1px solid var(--cyan)}.yaml-import-card .button-row{padding:0 16px 16px}.yaml-supported{display:flex;gap:12px;margin:0 16px 14px;padding:8px;border-left:2px solid var(--cyan);background:#0b1d21;font-size:8px}.yaml-supported strong{color:var(--cyan)}.yaml-supported span{color:var(--muted)}
      .recipe-config-field{display:block;min-width:0;margin:0}.recipe-field-heading{display:flex!important;align-items:center;justify-content:space-between;gap:6px;min-height:26px;margin-bottom:4px!important}.recipe-field-heading>span{margin:0!important}.recipe-field-heading button{display:flex;align-items:center;gap:3px;min-height:24px;padding:2px 5px;color:var(--cyan);font-size:7px}.recipe-field-heading button ha-icon{--mdc-icon-size:13px}
      .fixed-value{display:flex;align-items:center;min-height:38px;padding:8px 12px;border:1px solid var(--line);color:var(--cyan)}.home-mode-note{display:flex;align-items:center;gap:10px;margin:12px 0;padding:10px;border:1px solid #267680;background:#0a1d22}.home-mode-note ha-icon{color:var(--cyan)}.home-mode-note strong,.home-mode-note small{display:block}.home-mode-note strong{font-size:11px;color:var(--cyan)}.home-mode-note small{margin-top:3px;font-size:9px;color:var(--muted)}.page-render-settings{display:grid;grid-template-columns:repeat(4,minmax(130px,1fr));gap:10px;margin:12px 0;padding:12px;border:1px solid #143c42;background:#071014}.scale-field label span{float:right;color:var(--cyan)}.scale-field input{padding:0}.ha-cards-preview{display:grid;place-items:center;align-content:center;gap:10px;min-height:440px;border:1px dashed #267680;background:rgba(2,10,13,.82);text-align:center}.ha-cards-preview ha-icon{color:var(--cyan);--mdc-icon-size:58px}.ha-cards-preview strong{color:var(--cyan);font-size:16px}.ha-cards-preview span{color:#d8f7f7;font-size:12px}.ha-cards-preview small{max-width:420px;color:var(--muted);font-size:10px}.page-link-card{display:grid;grid-template-columns:28px minmax(0,1fr) auto;align-items:center;gap:8px;width:100%;padding:9px;text-align:left;border-color:#267680;background:#0a1d22}.page-link-card ha-icon{color:var(--cyan);--mdc-icon-size:21px}.page-link-card span{min-width:0}.page-link-card strong,.page-link-card small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.page-link-card strong{color:#d8f7f7;font-size:10px}.page-link-card small{margin-top:2px;color:var(--muted);font-size:7px}.page-link-card em{color:var(--cyan);font-size:7px;font-style:normal}.entity-picker-search{display:grid;grid-template-columns:24px minmax(0,1fr);align-items:center;gap:8px;margin:0 16px 8px;padding:0 10px;border:1px solid var(--line);background:#061014}.entity-picker-search:focus-within{border-color:var(--cyan)}.entity-picker-search ha-icon{color:var(--cyan);--mdc-icon-size:20px}.entity-picker-search input{min-height:44px;padding:8px 0;border:0;background:transparent;outline:0}.entity-picker-summary{padding:0 16px 8px;color:var(--muted);font-size:9px}.entity-picker-list{display:grid;max-height:min(480px,55vh);overflow:auto;border-top:1px solid #143c42}.entity-picker-option{display:grid;grid-template-columns:28px minmax(0,1fr) auto;align-items:center;gap:10px;width:100%;min-height:54px;padding:8px 16px;border:0;border-bottom:1px solid #143c42;text-align:left}.entity-picker-option:hover{background:#0b2024}.entity-picker-option[hidden]{display:none}.entity-picker-option ha-icon{color:var(--cyan);--mdc-icon-size:23px}.entity-picker-option span{min-width:0}.entity-picker-option strong,.entity-picker-option small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.entity-picker-option strong{font-size:11px}.entity-picker-option small{margin-top:3px;color:var(--muted);font-size:9px}.entity-picker-option em{max-width:110px;overflow:hidden;text-overflow:ellipsis;color:#82c8cc;font-size:9px;font-style:normal;white-space:nowrap}.entity-picker-empty{padding:28px 16px;text-align:center;color:var(--muted);font-size:11px}.entity-picker-empty[hidden]{display:none}
      @container(max-width:700px){.entity-card{grid-template-columns:15px 26px minmax(0,1fr) auto 30px}.tap-mode{display:none}.editor-modal{padding:10px}.screen-tabs{position:sticky;top:0;z-index:5;background:#050b0e}.entity-picker-option{grid-template-columns:26px minmax(0,1fr)}.entity-picker-option em{display:none}.page-render-settings{grid-template-columns:1fr}.ha-cards-preview{min-height:280px}}
      .preview-stage.radial_command_overview{grid-template-columns:17fr 19fr 28fr 19fr 20fr;grid-template-rows:1fr 1fr;grid-template-areas:"overview left_menu reactor right_menu media" "overview left_menu reactor right_menu events"}.preview-stage.radial_command_overview .slot-overview{grid-area:overview}.preview-stage.radial_command_overview .slot-left_menu{grid-area:left_menu}.preview-stage.radial_command_overview .slot-reactor{grid-area:reactor}.preview-stage.radial_command_overview .slot-right_menu{grid-area:right_menu}.preview-stage.radial_command_overview .slot-media{grid-area:media}.preview-stage.radial_command_overview .slot-events{grid-area:events}
      .page-header{margin-bottom:12px}.task-tabs{display:flex;gap:6px;max-width:100%;overflow-x:auto;margin-bottom:12px;padding-bottom:2px;border-bottom:1px solid var(--line)}.task-tab{display:flex;align-items:center;gap:7px;min-width:120px;border-bottom:3px solid transparent}.task-tab ha-icon{--mdc-icon-size:18px}.task-tab.selected{color:#021012;background:var(--cyan);border-color:var(--cyan)}.profile-context{display:grid;grid-template-columns:minmax(220px,420px) 1fr auto;align-items:end;gap:12px;min-width:0;margin-bottom:16px;padding:10px 12px;border:1px solid var(--line);background:#071014}.profile-context label{min-width:0;margin:0}.profile-context select{margin-top:5px}.profile-context span{align-self:center;color:var(--muted);font-size:10px}.task-workspace{min-width:0;max-width:100%;overflow:hidden}.settings-page,.assignments{min-width:0;padding:18px;border:1px solid var(--line);background:rgba(10,21,25,.94)}.settings-heading{display:flex;align-items:end;justify-content:space-between;gap:20px;margin-bottom:18px;padding-bottom:14px;border-bottom:1px solid #143c42}.settings-heading h2{margin:3px 0 5px;font-size:19px}.settings-heading p{color:var(--muted);font-size:10px}.profiles-layout{display:grid;grid-template-columns:minmax(220px,320px) minmax(0,1fr);gap:18px;min-width:0}.profile-list,.profile-settings,.advanced-grid article{min-width:0;padding:14px;border:1px solid #143c42;background:#071014}.profile-settings{display:grid;grid-template-columns:repeat(3,minmax(160px,1fr));gap:12px;align-items:end}.profile-delete{grid-column:1/-1;justify-self:start}.advanced-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;min-width:0}.advanced-grid article h2{margin:0 0 6px}.advanced-grid article p{min-height:32px;margin-bottom:12px;color:var(--muted);font-size:10px}.advanced-grid article>button{width:100%;margin-top:8px}.screen-workspace{display:grid;grid-template-columns:190px minmax(0,1fr);gap:14px;min-width:0}.screen-list,.screens,.screen-card{min-width:0;max-width:100%}.screen-list{align-self:start;padding:12px;border:1px solid var(--line);background:rgba(10,21,25,.94)}.screen-list-heading{display:flex;align-items:center;justify-content:space-between;margin-bottom:9px}.screen-list-heading label{margin:0}.screen-list .screen-tab{display:block;width:100%;margin-bottom:6px;text-align:left}.panel-picker{min-width:0;margin:12px 0;padding:10px;border:1px solid #143c42;background:#071014}.panel-picker-heading{display:flex;align-items:baseline;gap:9px;margin-bottom:8px}.panel-picker-heading strong{color:var(--cyan);font-size:9px}.panel-picker-heading small{color:var(--muted);font-size:8px}.panel-picker-list{display:flex;gap:7px;max-width:100%;overflow-x:auto;padding-bottom:2px}.panel-picker-item{display:grid;grid-template-columns:22px minmax(100px,1fr);grid-template-rows:auto auto;gap:2px 7px;min-width:150px;text-align:left}.panel-picker-item ha-icon{grid-row:1/3;align-self:center;color:var(--cyan);--mdc-icon-size:19px}.panel-picker-item span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.panel-picker-item small{color:var(--muted);font-size:7px}.panel-picker-item.selected{border-color:var(--cyan);background:#0b2024;color:var(--cyan)}.add-panel{min-width:0;margin-bottom:10px}.add-panel summary{cursor:pointer;color:var(--cyan);font-size:9px}.add-panel .panel-toolbar{margin-top:7px}.focused-panel-editor{min-width:0;min-height:420px;overflow:hidden;padding:12px;border:1px solid #143c42;background:rgba(2,10,13,.82)}.focused-panel-editor>.section-block{min-width:0;min-height:390px;border:1px solid var(--line);border-top:3px solid var(--cyan);padding:14px;background:rgba(7,17,21,.96)}.focused-panel-editor .slot-heading{align-items:end}.focused-panel-editor .entity-canvas{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:8px}.focused-panel-editor .drop-empty{grid-column:1/-1}.focused-panel-editor .quick-command-list{max-height:none}.focused-panel-editor .selected-entities{max-height:none}.backend-config{margin:0;padding:18px;border:1px solid var(--line);background:rgba(10,21,25,.94)}.backend-config h2{margin-top:0}
      @container(max-width:900px){.profiles-layout,.screen-workspace,.advanced-grid{grid-template-columns:minmax(0,1fr)}.screen-list{display:flex;gap:6px;width:100%;overflow-x:auto}.screen-list-heading{min-width:90px}.screen-list .screen-tab{min-width:130px;margin:0}.profile-settings{grid-template-columns:1fr}.profile-context{grid-template-columns:minmax(0,1fr) auto}.profile-context span{display:none}}
      @container(max-width:600px){.task-tab{min-width:auto;flex:1;justify-content:center}.task-tab ha-icon{display:none}.profile-context{grid-template-columns:1fr}.focused-panel-editor{padding:6px}.focused-panel-editor .entity-canvas{grid-template-columns:1fr}.settings-heading{align-items:stretch;flex-direction:column}.settings-heading .button-row{width:100%}}
      :host{--font-scale:1;--font-xxs:calc(7px * var(--font-scale));--font-xs:calc(8px * var(--font-scale));--font-sm:calc(10px * var(--font-scale));--font-md:calc(12px * var(--font-scale));--font-lg:calc(17px * var(--font-scale));font-size:var(--font-sm)}
      main,div,article,section,aside,details,summary,span,strong,small,em,label{font-size:inherit}select,input,textarea,button,ha-selector{font:inherit;color:inherit}.screen-font-scale{width:130px;min-width:130px}.screen-font-scale input{font-size:var(--font-sm)}
      .editor-modal{font-size:var(--font-md)}.editor-modal-card>header h2{font-size:var(--font-lg)}.editor-modal-card>header button{width:40px;min-height:40px}.dialog-copy{font-size:var(--font-md);line-height:1.5}.dialog-fields label{font-size:var(--font-sm)}.dialog-fields input,.dialog-fields select{font-size:var(--font-md)}.entity-picker-option strong{font-size:var(--font-md)}.entity-picker-option small,.entity-picker-option em,.attribute-option small{font-size:var(--font-sm)}
      .quick-command-panel>summary{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:42px;padding:8px 10px;border:1px solid #245c63;color:var(--cyan);cursor:pointer;touch-action:manipulation}.quick-command-panel>summary small{color:var(--muted);font-size:var(--font-xs)}.quick-command-panel[open]>summary{margin-bottom:10px}.quick-command-panel:not([open]){min-height:42px}
      .profile-context-picker{min-width:0}.profile-context-picker>label{margin:0 0 5px}.profile-context-choices{display:flex;flex-wrap:wrap;gap:6px}.profile-context-choices .profile-choice{width:auto;min-width:150px}
      .layout-preview{margin:12px 0;padding:10px;border:1px solid #143c42;background:#071014}.layout-preview .preview-stage{height:220px;margin-top:8px}.layout-preview .preview-slot{padding:5px;cursor:grab;touch-action:none}.layout-preview .preview-slot:active{cursor:grabbing}.layout-preview .preview-slot.selected{border-color:var(--cyan);background:rgba(69,232,232,.16);box-shadow:inset 0 0 0 1px var(--cyan)}.layout-preview .preview-slot.dragging{opacity:.45}.layout-preview .preview-slot span{font-size:8px}.layout-preview .preview-slot strong{font-size:9px}.layout-preview .preview-slot small{font-size:7px}.preview-stage.interactive-preview.freeform_grid{grid-template-columns:repeat(4,minmax(0,1fr));grid-auto-rows:minmax(56px,1fr);grid-template-areas:none}.preview-stage.interactive-preview.freeform_grid .preview-slot{grid-area:auto}.preview-stage.interactive-preview.full_page{grid-template-columns:1fr;grid-template-rows:1fr}

      .grid-designer{padding:16px;margin:14px 0;border:1px solid var(--line);background:#061015}.canvas-heading{display:flex;gap:16px;justify-content:space-between;align-items:start}.canvas-heading strong{color:var(--cyan)}.canvas-heading p,.canvas-hint{font-size:11px;line-height:1.6;color:var(--muted);max-width:780px}.canvas-settings{display:flex;flex-wrap:wrap;gap:10px;align-items:end;margin:16px 0}.canvas-settings label{max-width:160px;flex:1;min-width:110px}.canvas-settings input{margin-top:6px}.viewport-choices{display:flex;gap:4px}.viewport-choices .selected{background:var(--cyan);color:#021012}.canvas-presets{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px}.canvas-presets>span{grid-column:1/-1;font-size:10px;color:var(--muted)}.canvas-presets>button{display:flex;flex-direction:column;align-items:start;text-align:left;gap:8px;padding:12px}.canvas-presets strong{color:var(--cyan);font-size:12px}.canvas-presets small{font-size:10px;line-height:1.4}.preset-sketch{display:grid;width:100%;height:58px;gap:3px;grid-template-columns:repeat(4,1fr);grid-template-rows:repeat(2,1fr)}.preset-sketch i{background:#14343e;border:1px solid #308c9e}.preset-hero i:first-child,.preset-mosaic i:first-child{grid-column:span 2;grid-row:span 2}.preset-hero i:nth-child(2){grid-column:span 2}.preset-briefing i:first-child{grid-column:1/-1}.preset-briefing{grid-template-columns:repeat(3,1fr)}.preset-wall{grid-template-columns:repeat(2,1fr)}.preset-whole_home{grid-template-columns:5fr 3fr 4fr;grid-template-rows:12px 1fr}.preset-whole_home i:first-child{grid-column:1/-1}.canvas-scroll{max-height:580px;overflow:auto;border:1px solid #17434a;background:#03080d;padding:8px;margin:12px auto 0}.canvas-scroll.viewport-tablet{max-width:800px}.canvas-scroll.viewport-phone{max-width:360px}.advanced-canvas{display:grid;position:relative;isolation:isolate}.canvas-cell{padding:0;min-height:0;min-width:0;border:1px dashed #17343d;background:#071119;color:#38606d;font-size:8px;z-index:0}.canvas-cell:hover:not(:disabled){background:#123b46}.canvas-panel{position:relative;min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column;gap:6px;align-items:start;justify-content:center;padding:10px;border:1px solid #387e91;border-left:3px solid var(--cyan);background:linear-gradient(135deg,#102b38,#08121e);z-index:1;text-align:left;cursor:grab}.canvas-panel.selected{border-color:var(--cyan);box-shadow:inset 0 0 0 1px var(--cyan)}.canvas-panel strong{font-size:10px;color:var(--cyan)}.canvas-panel span{font-size:12px}.canvas-panel small{font-size:9px}.canvas-panel.dragging{opacity:.4}.canvas-resize{position:absolute;bottom:0;right:0;display:grid;place-items:center;width:28px;height:28px;background:#12313e;color:var(--cyan);cursor:nwse-resize;touch-action:none;user-select:none}.panel-dimensions{display:flex;flex-wrap:wrap;gap:8px}.panel-dimension{min-width:110px;flex:1}@container(max-width:800px){.canvas-presets{grid-template-columns:repeat(2,minmax(0,1fr))}.canvas-heading{flex-direction:column}}@container(max-width:480px){.canvas-presets{grid-template-columns:1fr}.grid-designer{padding:8px}}

      .visual-workspace{font-family:system-ui,sans-serif;font-size:13px;display:grid;grid-template-columns:215px minmax(0,1fr) 235px;gap:12px;align-items:start}.visual-stage{min-width:0}.visual-library,.visual-inspector{padding:14px;border:1px solid var(--line);background:#0a1519;position:sticky;top:10px;max-height:85vh;overflow:auto}.visual-library h2,.visual-inspector h2{margin:0 0 12px}.visual-library p,.visual-inspector p{font-size:11px;line-height:1.5;color:var(--muted)}.visual-library label,.visual-inspector label{margin:14px 0 0}.visual-library input,.visual-inspector input,.visual-inspector select{margin-top:5px;min-width:0}.visual-inspector>button{margin-top:10px;width:100%}.visual-panel-library{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin:12px 0}.visual-panel-library button{font-size:10px;padding:6px;cursor:grab}.visual-library-entities{display:grid;gap:5px;margin-top:10px}.visual-library-entities>button{display:flex;align-items:center;gap:6px;text-align:left;padding:7px;min-width:0;cursor:grab}.visual-library-entities button span{min-width:0;flex:1}.visual-library-entities strong,.visual-library-entities small{display:block;overflow:hidden;text-overflow:ellipsis;font-size:10px}.visual-library-entities small{font-size:9px;color:var(--muted)}.visual-library-entities ha-icon{--mdc-icon-size:18px;color:var(--cyan)}.canvas-panel{display:block;padding:0;overflow:auto;cursor:default}.visual-panel-header{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:0;padding:8px;border-bottom:1px solid var(--line);cursor:grab}.visual-panel-header>span{min-width:0;overflow:hidden;text-overflow:ellipsis;font-size:11px}.visual-panel-header>button{min-height:24px;padding:2px 6px}.visual-panel-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;padding:8px 8px 25px}.visual-entity-card{display:flex;align-items:center;gap:6px;min-width:0;min-height:48px;padding:7px;text-align:left;background:#122735;border:1px solid #285b6a;cursor:grab}.visual-entity-card span{min-width:0;flex:1}.visual-entity-card strong,.visual-entity-card small{display:block;overflow:hidden;text-overflow:ellipsis;font-size:10px}.visual-entity-card em{font-size:9px;color:var(--cyan);font-style:normal}.visual-entity-card.is-tile{flex-wrap:wrap;border-radius:8px}.visual-entity-card.is-tile em{width:100%;text-align:right}.visual-design-preview{grid-column:1/-1;padding:10px;text-align:center;font-size:15px;white-space:pre-wrap;overflow-wrap:anywhere}.visual-design-preview.design-heading{font-size:24px;font-weight:600;color:var(--cyan)}.visual-design-preview img{width:100%;height:120px;object-fit:contain}.visual-inspector textarea{min-height:80px;width:100%;margin-top:5px}.visual-entity-card.selected{outline:2px solid var(--cyan)}.visual-entity-card ha-icon{--mdc-icon-size:18px;color:var(--cyan)}.visual-add-card{grid-column:1/-1;min-height:62px;border-style:dashed;font-size:10px}.visual-layout-tools{display:flex;flex-wrap:wrap;gap:10px;align-items:start;margin:10px 0}.canvas-options{flex:1;min-width:0}.canvas-options>summary,.visual-advanced>summary{padding:10px;cursor:pointer;border:1px solid var(--line)}.visual-library label,.visual-inspector label{font-size:12px}.visual-inspector input,.visual-inspector select{font-size:12px}.visual-entity-card strong{font-size:12px}.visual-workspace .grid-designer{margin:0;padding:12px}.visual-workspace .canvas-presets{grid-template-columns:repeat(auto-fit,minmax(130px,1fr))}.visual-workspace .canvas-presets small{display:none}.visual-workspace .canvas-heading{flex-direction:column}.visual-workspace .canvas-scroll{max-height:680px}@container(max-width:1200px){.visual-workspace{grid-template-columns:185px minmax(0,1fr)}.visual-inspector{position:static;grid-column:1/-1;max-height:none;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.visual-inspector h2,.visual-inspector>p{grid-column:1/-1}}@container(max-width:700px){.visual-workspace{grid-template-columns:minmax(0,1fr)}.visual-library{position:static;max-height:350px}.visual-inspector{grid-template-columns:1fr}.visual-library-entities{grid-template-columns:repeat(2,minmax(0,1fr))}}
    `;
  }
}

if (!customElements.get("biofects-butler-panel")) {
  customElements.define("biofects-butler-panel", BiofectsButlerPanel);
}
