const columnsByModule = {
  "product-definitions": ["name", "definition_type", "source_id", "id"],
  "product-definition-positions": ["position", "parent_definition_id", "child_definition_id", "sequence", "quantity"],
  "product-definition-components": ["component_id", "definition_id", "component_group", "section", "side", "quantity_rule", "measurement"],
  components: ["Description", "Component Type", "id"],
  "validation-runs": ["id", "created_at", "all_match"]
};

const labels = {
  id: "ID",
  source_id: "Source ID",
  definition_type: "Definition Type",
  parent_definition_id: "Parent Definition",
  child_definition_id: "Child Definition",
  component_id: "Component",
  definition_id: "Product Definition",
  component_group: "Group",
  quantity_rule: "Quantity Rule",
  all_match: "All Match",
  created_at: "Created At"
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function humanize(value) {
  return labels[value] || value.replaceAll("_", " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

function recordLink(module, id, label = id) {
  return `<a href="#${module}/${encodeURIComponent(id)}">${escapeHtml(label)}</a>`;
}

function linkedValue(key, value) {
  if (!value && value !== 0) return '<span class="muted">—</span>';
  if (["parent_definition_id", "child_definition_id", "definition_id"].includes(key)) {
    return recordLink("product-definitions", value);
  }
  if (key === "component_id") return recordLink("components", value);
  if (key === "all_match") return `<span class="badge">${value ? "Match" : "Invalid / differences"}</span>`;
  return escapeHtml(value);
}

export function parseRoute(hash) {
  const [module = "product-definitions", encodedRecordId] = String(hash || "")
    .replace(/^#/, "")
    .split("/");
  return { module: module || "product-definitions", recordId: encodedRecordId ? decodeURIComponent(encodedRecordId) : null };
}

export function renderModuleRecords(module, records) {
  const columns = columnsByModule[module.id] || Object.keys(records[0] || {}).slice(0, 6);
  const header = columns.map(column => `<th>${escapeHtml(humanize(column))}</th>`).join("");
  const body = records.map(record => {
    const cells = columns.map((column, index) => {
      const value = record[column];
      const content = index === 0
        ? `<a class="primary-link" href="#${module.id}/${encodeURIComponent(record.id)}">${escapeHtml(value ?? record.id)}</a>`
        : linkedValue(column, value);
      return `<td>${content}</td>`;
    }).join("");
    return `<tr>${cells}</tr>`;
  }).join("");
  if (!records.length) return '<div class="empty">No records match this view.</div>';
  return `<div class="card"><table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function renderFields(record) {
  return Object.entries(record).map(([key, value]) => `
    <div class="field">
      <span class="field-label">${escapeHtml(humanize(key))}</span>
      <div class="field-value">${linkedValue(key, value)}</div>
    </div>`).join("");
}

function relatedModule(name) {
  if (name === "positions") return "product-definition-positions";
  if (name === "components" || name === "definition_components") return "product-definition-components";
  return "validation-runs";
}

function renderRelated(name, records) {
  if (!records?.length) return "";
  const module = { id: relatedModule(name), label: humanize(name) };
  return `<section class="related"><h3>${escapeHtml(module.label)}</h3>${renderModuleRecords(module, records)}</section>`;
}

export function renderRecordDetail(module, payload) {
  const title = payload.record.name || payload.record.Description || payload.record.position || payload.record.id;
  return `
    <a class="back" href="#${module.id}">← Back to ${escapeHtml(module.label)}</a>
    <div class="page-header"><div><p class="eyebrow muted">${escapeHtml(module.label)}</p><h2>${escapeHtml(title)}</h2></div></div>
    <section class="card detail-grid">${renderFields(payload.record)}</section>
    ${Object.entries(payload.related || {}).map(([name, records]) => renderRelated(name, records)).join("")}`;
}

async function fetchJson(url) {
  const response = await fetch(url);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
  return payload;
}

async function startBrowser() {
  const app = document.querySelector("#app");
  const navigation = document.querySelector("#module-nav");
  const modules = await fetchJson("/api/modules");
  const moduleById = new Map(modules.map(module => [module.id, module]));

  async function render() {
    const route = parseRoute(location.hash);
    const module = moduleById.get(route.module) || modules[0];
    navigation.innerHTML = modules.map(item => `
      <a class="module-link ${item.id === module.id ? "active" : ""}" href="#${item.id}">${escapeHtml(item.label)}</a>`).join("");
    app.innerHTML = '<div class="loading">Loading model…</div>';
    try {
      if (route.recordId) {
        const payload = await fetchJson(`/api/${module.id}/${encodeURIComponent(route.recordId)}`);
        app.innerHTML = renderRecordDetail(module, payload);
      } else {
        const payload = await fetchJson(`/api/${module.id}`);
        app.innerHTML = `
          <div class="page-header">
            <div><p class="muted record-count">${payload.records.length} records</p><h2>${escapeHtml(module.label)}</h2></div>
            <input class="search" type="search" placeholder="Search ${escapeHtml(module.label)}" aria-label="Search ${escapeHtml(module.label)}">
          </div>
          <div id="records">${renderModuleRecords(module, payload.records)}</div>`;
        const search = app.querySelector(".search");
        let timer;
        search.addEventListener("input", () => {
          clearTimeout(timer);
          timer = setTimeout(async () => {
            try {
              const filtered = await fetchJson(`/api/${module.id}?q=${encodeURIComponent(search.value)}`);
              app.querySelector("#records").innerHTML = renderModuleRecords(module, filtered.records);
            } catch (error) {
              app.querySelector("#records").innerHTML = `<div class="error">${escapeHtml(error.message)}</div>`;
            }
          }, 180);
        });
      }
      app.focus();
    } catch (error) {
      app.innerHTML = `<div class="error"><strong>Unable to load this view.</strong><br>${escapeHtml(error.message)}</div>`;
    }
  }

  window.addEventListener("hashchange", render);
  if (!location.hash) location.hash = modules[0].id;
  await render();
}

if (typeof document !== "undefined") {
  startBrowser().catch(error => {
    document.querySelector("#app").innerHTML = `<div class="error">${escapeHtml(error.message)}</div>`;
  });
}
