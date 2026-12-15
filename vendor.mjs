/**
 * Re-vendor `client.js` from the desktop app's own build — `node vendor.mjs`.
 *
 * Reads @deepseek-ai/dsh-client-ui-model-selection's shipped browser bundle straight
 * out of the running app's `app.asar` (the desktop profile's client rows come from
 * there, not from the profile's node_modules), extracts clsx, the CSS module map,
 * TextSearchIndex, provider order, ModelSelect, and its compiled stylesheet, then
 * re-applies the hover and native-command delta. Anchors are checked, so an upstream
 * refactor fails loudly instead of producing a half-patched bundle; the file it
 * writes is the one `check-client.mjs` then verifies.
 *
 * Run after updating the desktop app. Expect the CSS hash (`htuFrW_`) to change with
 * the app build — check-client.mjs asserts it, so update that assertion too.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ASAR = "/Applications/DeepSeek Harness.app/Contents/Resources/app.asar";
const PKG = "dsh/node_modules/@deepseek-ai/dsh-client-ui-model-selection";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "client.js");

//#region asar reader (the shell cannot traverse app.asar; node can)
function readAsar(archive, path) {
	const buf = readFileSync(archive);
	const jsonStart = buf.indexOf('{"files":');
	if (jsonStart < 0) throw new Error(`not an asar archive: ${archive}`);
	const jsonLen = buf.readUInt32LE(jsonStart - 4);
	const header = JSON.parse(buf.slice(jsonStart, jsonStart + jsonLen).toString("utf8"));
	const base = jsonStart + jsonLen + ((4 - ((jsonStart + jsonLen) % 4)) % 4);
	let node = header;
	for (const part of path.split("/").filter(Boolean)) node = node?.files?.[part];
	if (node === undefined || node.files !== undefined) throw new Error(`not a file in ${archive}: ${path}`);
	return buf.slice(base + Number(node.offset), base + Number(node.offset) + Number(node.size)).toString("utf8");
}
//#endregion

//#region checked string patching
function replaceOnce(text, needle, replacement, label) {
	const at = text.indexOf(needle);
	if (at < 0) throw new Error(`anchor not found (${label}): ${needle}`);
	if (text.indexOf(needle, at + 1) >= 0) throw new Error(`anchor not unique (${label}): ${needle}`);
	return text.slice(0, at) + replacement + text.slice(at + needle.length);
}

function sliceBetween(text, startNeedle, endNeedle, label) {
	const start = text.indexOf(startNeedle);
	if (start < 0) throw new Error(`start anchor not found (${label}): ${startNeedle}`);
	const end = text.indexOf(endNeedle, start + startNeedle.length);
	if (end < 0) throw new Error(`end anchor not found (${label}): ${endNeedle}`);
	return text.slice(start, end);
}
//#endregion

//#region assemble
const official = readAsar(ASAR, `${PKG}/lib/client.js`);
const version = JSON.parse(readAsar(ASAR, `${PKG}/package.json`)).version;

// 1. Extract the contiguous block: clsx + ModelSelect_module_css_default + TextSearchIndex + orderModelProviders + ModelSelect.
const helpersAndComponent = sliceBetween(
	official,
	"function r(e){var t,f,n=",
	"const zh={",
	"helpers + ModelSelect"
);

// Split at `const ROOT_PANE=` so we only patch inside ModelSelect.
const msSplit = helpersAndComponent.indexOf("const ROOT_PANE=");
if (msSplit < 0) throw new Error("ROOT_PANE anchor not found");
const vendoredHelpers = helpersAndComponent.slice(0, msSplit);
let component = helpersAndComponent.slice(msSplit);

// 2. Extract the compiled CSS from `meta:()=>({stylesheets:{"src/client/ModelSelect.module.css":{text:context=>`...`}}})`.
const cssAnchor = '"src/client/ModelSelect.module.css":{text:context=>`';
const cssStart = official.indexOf(cssAnchor);
if (cssStart < 0) throw new Error("compiled ModelSelect.module.css not found in meta.stylesheets");
const cssEnd = official.indexOf("`}}}", cssStart + cssAnchor.length);
if (cssEnd < 0) throw new Error("end of compiled ModelSelect.module.css not found");
const cssText = official.slice(cssStart + cssAnchor.length, cssEnd);

// 3. Patch ModelSelect -> HoverModelSelect.
const HOVER_CONSTANTS = [
	"//#region hover shortcut timings",
	"const HOVER_OPEN_DELAY = 150;",
	"const HOVER_CLOSE_DELAY = 300;",
	"//#endregion",
	""
].join("\n");

component = HOVER_CONSTANTS + component;

// Rename component & guard renderSlot (shadow entry does not redeclare official child slots).
component = replaceOnce(
	component,
	"function ModelSelect({locked,available,directory,load,select,resolveText,t,renderSlot,useMobile,useDocumentPortal}){",
	"function HoverModelSelect({registerCommands,locked,available,directory,load,select,resolveText,t,renderSlot,useMobile,useDocumentPortal}){const safeRenderSlot=typeof renderSlot===\"function\"?renderSlot:(_name,_props,options)=>options?.fallback??null;",
	"ModelSelect signature"
);

// Route all renderSlot calls through safeRenderSlot so missing child slots fall back cleanly.
if (!component.includes("renderSlot(`conversation.input.model.label`")) {
	throw new Error("ModelSelect label slot call not found");
}
component = component.replaceAll("renderSlot(", "safeRenderSlot(");

// Hover hooks (before `if(!available)return null;`).
component = replaceOnce(
	component,
	"const itemRefs=(0,react.useRef)([]);",
	[
		"const itemRefs=(0,react.useRef)([]);",
		"// Hover state (dsh-custom-desktop). Declared before `if (!available) return null`.",
		"const hoverTimers=(0,react.useRef)({open:0,close:0});",
		"const hoverPinned=(0,react.useRef)(false);",
		"(0,react.useEffect)(()=>{if(!open)hoverPinned.current=false;},[open]);",
		"(0,react.useEffect)(()=>()=>{if(hoverTimers.current.open!==0)clearTimeout(hoverTimers.current.open);if(hoverTimers.current.close!==0)clearTimeout(hoverTimers.current.close);hoverTimers.current.open=0;hoverTimers.current.close=0;},[]);"
	].join("\n"),
	"hover hooks"
);

// Publish native shortcut commands before `if(!available)return null;`.
component = replaceOnce(
	component,
	"if(!available)return null;",
	[
		"(0,react.useEffect)(()=>{if(available)load();},[available,directory]);",
		"(0,react.useLayoutEffect)(()=>registerCommands((action)=>{",
		"if(!available||locked||busy)return{status:\"blocked\",reason:\"当前模型选择不可用或正在更新\"};",
		"if(action===\"model\")return{status:\"handled\",run:()=>{show();drill(MODEL_PANE);pinHover();}};",
		"if(state.current===null||effortChoices.length<2)return{status:\"blocked\",reason:\"当前模型没有可切换的推理等级，或模型目录尚未就绪\"};",
		"const index=effortChoices.findIndex((choice)=>choice.effort===effectiveEffort);",
		"return{status:\"handled\",run:()=>chooseEffort(effortChoices[(index+1)%effortChoices.length].effort)};",
		"}));",
		"if(!available)return null;"
	].join("\n"),
	"registerCommands hook"
);

// Hover handlers, next to `back`.
component = replaceOnce(
	component,
	"const back=from=>{",
	[
		"//#region hover interaction (dsh-custom-desktop)",
		"const clearHover=()=>{if(hoverTimers.current.open!==0)clearTimeout(hoverTimers.current.open);if(hoverTimers.current.close!==0)clearTimeout(hoverTimers.current.close);hoverTimers.current.open=0;hoverTimers.current.close=0;};",
		"const hoverOpen=(next)=>{if(open||hoverPinned.current)return;clearHover();hoverTimers.current.open=setTimeout(()=>{hoverTimers.current.open=0;setSelectionFocus(false);setQuery(\"\");setHighlightedIndex(null);paneFocus.current=null;setPane(next);setOpen(true);reload();},HOVER_OPEN_DELAY);};",
		"const hoverLeave=()=>{if(hoverPinned.current)return;clearHover();hoverTimers.current.close=setTimeout(()=>{hoverTimers.current.close=0;close();},HOVER_CLOSE_DELAY);};",
		"const pinHover=()=>{hoverPinned.current=true;clearHover();};",
		"//#endregion",
		"const back=from=>{"
	].join("\n"),
	"hover handlers"
);

// Root subtree: enter/leave + pin on press.
component = replaceOnce(
	component,
	"onKeyDown:onRootKeyDown,onBlur,onMouseDown:event=>{",
	"onKeyDown:onRootKeyDown,onBlur,onMouseEnter:clearHover,onMouseLeave:hoverLeave,onMouseDown:event=>{pinHover();",
	"root mouse handlers"
);

// Trigger captions: hover targets.
component = replaceOnce(
	component,
	"className:ModelSelect_module_css_default.triggerLabel,",
	"className:ModelSelect_module_css_default.triggerLabel,onMouseEnter:()=>hoverOpen(MODEL_PANE),",
	"triggerLabel hover"
);
component = replaceOnce(
	component,
	"className:ModelSelect_module_css_default.triggerEffort,",
	"className:ModelSelect_module_css_default.triggerEffort,onMouseEnter:()=>hoverOpen(reasoning===void 0?ROOT_PANE:EFFORT_PANE),",
	"triggerEffort hover"
);

// Portal menu: own enter/leave/pin.
component = replaceOnce(
	component,
	"className:clsx(ModelSelect_module_css_default.menu,",
	"onMouseEnter:clearHover,onMouseLeave:hoverLeave,onMouseDown:pinHover,className:clsx(ModelSelect_module_css_default.menu,",
	"portal menu hover"
);
//#endregion

//#region output
const styleBlock = `\t\t//#region model-select.css
\t\tconst css = ${JSON.stringify(cssText)};
\t\tconst tagId = "dsh-custom-desktop/model-select.css";
\t\tif (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
\t\t\tconst tag = document.createElement("style");
\t\t\ttag.dataset.plugin = "dsh-custom-desktop";
\t\t\ttag.dataset.pluginCss = tagId;
\t\t\ttag.textContent = css;
\t\t\tdocument.head.appendChild(tag);
\t\t}
\t\t//#endregion`;

const header = `/**
 * Browser half of \`dsh-custom-desktop\` — desktop-only hover and native
 * shortcuts on the composer's model seat (\`conversation.input.model\`).
 *
 * Strategy: register a second occupant of the single slot at priority -1 (a slot
 * renders its LOWEST-priority entry), which shadows the official ModelSelect. The
 * official plugin stays loaded and keeps providing everything this copy does not
 * need: the \`model\` dictionaries, the /model popup, and the per-session
 * ModelDirectoryResolver service behind \`ctx.modelDirectories\`.
 *
 * The component below is vendored from the build the DeepSeek Harness
 * desktop app ships — @deepseek-ai/dsh-client-ui-model-selection@${version}
 * (app.asar/dsh).
 *
 * Generated by \`node vendor.mjs\` — do not edit by hand; patch vendor.mjs instead.
 * Desktop-only by construction: the vendored markup and CSS are pinned to the
 * build above, so re-vendor whenever the app updates.
 *
 * @module dsh-custom-desktop/client
 */
window.__ModuleLoader__.load({
\tid: "dsh-custom-desktop",
\tfactory: (require) => {
\t\tvar module = { exports: {} };
\t\tvar exports = module.exports;
\t\tObject.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
\t\tlet _deepseek_ai_dsh_client_ui_primitives_client = require("@deepseek-ai/dsh-client-ui-primitives/client");
\t\tlet react_jsx_runtime = require("react/jsx-runtime");
\t\tlet react = require("react");
`;

const footer = `\t\t//#region plugin
\t\tfunction modelSelectable(address) {
\t\t\treturn address === void 0 || address.mode === "continuable";
\t\t}
\t\t/**
\t\t* Required services: the slot registry, the session face, the per-session model
\t\t* directory, remotes, locale (for resolveText), and uiResponsive (for useMobile).
\t\t*/
\t\tconst inject = [
\t\t\t"slots",
\t\t\t"sessions",
\t\t\t"modelDirectories",
\t\t\t"remote",
\t\t\t"remote.session",
\t\t\t"remote.models",
\t\t\t"remote.subagents",
\t\t\t"locale",
\t\t\t"uiResponsive"
\t\t];
\t\tfunction apply(ctx) {
\t\t\tconst commands = new Map();
\t\t\tinstallSessionDelete(ctx);
\t\t\tctx.inject(["shortcuts", "layout"], (scope) => {
\t\t\t\tfor (const [action, id, label] of [
\t\t\t\t\t["effort", "custom-desktop.reasoning-effort.cycle", "切换推理等级（Reasoning effort）"],
\t\t\t\t\t["model", "custom-desktop.model.open", "唤出模型选择卡"]
\t\t\t\t]) scope.effect(() => scope.shortcuts.register({
\t\t\t\t\tid,
\t\t\t\t\tlabel: () => label,
\t\t\t\t\taliases: [label, id, action === "effort" ? "reasoning effort" : "model selection"],
\t\t\t\t\tdefaults: {},
\t\t\t\t\tregions: ["page", "editable", "terminal"],
\t\t\t\t\tmodals: [],
\t\t\t\t\tresolve: (context) => {
\t\t\t\t\t\tconst current = Object.values(ctx.sessions.list.getSnapshot().byId).find((row) => (row.retainedBy.mainView ?? 0) > 0);
\t\t\t\t\t\tconst resolve = current === undefined ? undefined : commands.get(current.id);
\t\t\t\t\t\tif (context.modal !== null || scope.layout.panelInfo.getSnapshot().activePanelId !== null || resolve === undefined) {
\t\t\t\t\t\t\treturn { status: "blocked", reason: "当前没有可操作的会话模型选择器" };
\t\t\t\t\t\t}
\t\t\t\t\t\treturn resolve(action);
\t\t\t\t\t}
\t\t\t\t}), id);
\t\t\t});
\t\t\tctx.inject(["slots", "modelDirectories"], (scope) => {
\t\t\t\tconst models = scope.modelDirectories;
\t\t\t\tconst sessions = scope.sessions;
\t\t\t\tconst EMPTY_DIRECTORY_SNAPSHOT = {
\t\t\t\t\tcurrent: null,
\t\t\t\t\troutable: null,
\t\t\t\t\tgroups: [],
\t\t\t\t\tfailures: [],
\t\t\t\t\tstatus: "idle",
\t\t\t\t\tpending: null,
\t\t\t\t\terror: null
\t\t\t\t};
\t\t\t\tconst EMPTY_DIRECTORY = {
\t\t\t\t\tsubscribe: () => () => {},
\t\t\t\t\tgetSnapshot: () => EMPTY_DIRECTORY_SNAPSHOT
\t\t\t\t};
\t\t\t\tlet seat;
\t\t\t\tlet retry;
\t\t\t\tlet backoff = 0;
\t\t\t\tlet disposed = false;
\t\t\t\tconst resolveText = (text) => typeof ctx.locale?.resolveText === "function" ? ctx.locale.resolveText(text) : String(text ?? "");
\t\t\t\tconst unavailableFace = () => ({
\t\t\t\t\tavailable: false,
\t\t\t\t\tregisterCommands: () => () => {},
\t\t\t\t\tdirectory: EMPTY_DIRECTORY,
\t\t\t\t\tload: () => {},
\t\t\t\t\tresolveText,
\t\t\t\t\tselect: () => Promise.resolve(void 0)
\t\t\t\t});
\t\t\t\tconst registerSeat = () => {
\t\t\t\t\tif (disposed || seat !== void 0) return;
\t\t\t\t\tseat = scope.slots.inject("conversation.input.model", () => scope.slots.register({
\t\t\t\t\t\tname: "conversation.input.model",
\t\t\t\t\t\tpriority: -1,
\t\t\t\t\t\tlocale: "model",
\t\t\t\t\t\tregistrant: "dsh-custom-desktop",
\t\t\t\t\t\tinject: (sessionId) => {
\t\t\t\t\t\t\tconst available = modelSelectable(sessions.subagentAddress(sessionId));
\t\t\t\t\t\t\tif (!available) return unavailableFace();
\t\t\t\t\t\t\tlet directory;
\t\t\t\t\t\t\ttry {
\t\t\t\t\t\t\t\tdirectory = models.directoryFor(sessionId);
\t\t\t\t\t\t\t} catch (error) {
\t\t\t\t\t\t\t\t// A session scope can be briefly absent while the client rebinds
\t\t\t\t\t\t\t\t// sessions (plugin install, host reconnect, session switch). Never
\t\t\t\t\t\t\t\t// throw here: an inject error permanently abdicates this single-slot
\t\t\t\t\t\t\t\t// entry. Drop and re-register the seat after the scope is ready.
\t\t\t\t\t\t\t\tif (retry === void 0) {
\t\t\t\t\t\t\t\t\tif (backoff === 0) console.warn("[dsh-custom-desktop] model seat is waiting for its session scope:", error);
\t\t\t\t\t\t\t\t\tbackoff = backoff === 0 ? 250 : Math.min(backoff * 2, 5000);
\t\t\t\t\t\t\t\t\tretry = setTimeout(() => {
\t\t\t\t\t\t\t\t\t\tretry = void 0;
\t\t\t\t\t\t\t\t\t\tif (disposed) return;
\t\t\t\t\t\t\t\t\t\tseat?.();
\t\t\t\t\t\t\t\t\t\tseat = void 0;
\t\t\t\t\t\t\t\t\t\tregisterSeat();
\t\t\t\t\t\t\t\t\t}, backoff);
\t\t\t\t\t\t\t\t}
\t\t\t\t\t\t\t\treturn unavailableFace();
\t\t\t\t\t\t\t}
\t\t\t\t\t\t\tbackoff = 0;
\t\t\t\t\t\t\treturn {
\t\t\t\t\t\t\t\tavailable,
\t\t\t\t\t\t\t\tregisterCommands: (resolve) => {
\t\t\t\t\t\t\t\t\tcommands.set(sessionId, resolve);
\t\t\t\t\t\t\t\t\treturn () => { if (commands.get(sessionId) === resolve) commands.delete(sessionId); };
\t\t\t\t\t\t\t\t},
\t\t\t\t\t\t\t\tdirectory: directory.store,
\t\t\t\t\t\t\t\tload: () => {
\t\t\t\t\t\t\t\t\tif (available) directory.load().catch(() => {});
\t\t\t\t\t\t\t\t},
\t\t\t\t\t\t\t\tresolveText,
\t\t\t\t\t\t\t\tselect: (selection) => available ? directory.select(selection) : Promise.resolve(void 0)
\t\t\t\t\t\t\t};
\t\t\t\t\t\t}
\t\t\t\t\t}, HoverModelSelect));
\t\t\t\t};
\t\t\t\tscope.effect(() => {
\t\t\t\t\tregisterSeat();
\t\t\t\t\treturn () => {
\t\t\t\t\t\tdisposed = true;
\t\t\t\t\t\tif (retry !== void 0) clearTimeout(retry);
\t\t\t\t\t\tseat?.();
\t\t\t\t\t\tseat = void 0;
\t\t\t\t\t};
\t\t\t\t}, "dsh-custom-desktop: model seat");
\t\t\t});
\t\t}
\t\texports.apply = apply;
\t\texports.inject = inject;
\t\texports.name = "dsh-custom-desktop";
\t\t//#endregion
\t\treturn module.exports;
\t},
\tmeta: () => ({
\t\tstylesheets: {
\t\t\t"dsh-custom-desktop/model-select.css": {
\t\t\t\ttext: () => ${JSON.stringify(cssText)}
\t\t\t}
\t\t}
\t})
});
`;

const out = [
	header,
	styleBlock,
	vendoredHelpers,
	component,
	// The deletion feature is authored separately: re-vendoring must retain it.
	readFileSync(join(dirname(fileURLToPath(import.meta.url)), "session-delete.client.js"), "utf8"),
	footer
].join("\n");

writeFileSync(OUT, out);
const hash = /\.([A-Za-z0-9_]+)_trigger\{/.exec(cssText)?.[1] ?? "?";
console.log(`vendored ${version} → ${OUT} (${out.split("\n").length} lines, css prefix ${hash}_)`);
//#endregion
