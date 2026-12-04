//#region compaction summary route card (dsh-custom-desktop)
/**
 * Row-configuration page for the optional compaction-summary route.
 *
 * The Plugins page renders a row's `plugins.row.config` entry with
 * `{ view, form }`: `form.state` is the Host-resolved Config of this plugin's
 * Loader row and `form.mutate` writes field operations through the config
 * editor. The provider/model choices come from the Host adapter catalog
 * (`remote.session`), so the dropdown lists exactly the routes this deployment
 * can serve; a stored route the catalog no longer advertises stays selectable.
 *
 * Staged edits are local until 保存; leaving the page drops them, matching the
 * page's own "only a save writes" contract.
 */
const COMPACTION_ROUTE_STYLE = {
	card: { display: "flex", flexDirection: "column", gap: "10px", padding: "4px 0 12px" },
	title: { fontSize: "13px", fontWeight: 600 },
	hint: { margin: 0, fontSize: "12px", opacity: 0.72, lineHeight: 1.5 },
	row: { display: "flex", alignItems: "center", gap: "10px", fontSize: "12px" },
	label: { minWidth: "52px", opacity: 0.8 },
	select: { minWidth: "260px", padding: "4px 6px", fontSize: "12px" },
	actions: { display: "flex", alignItems: "center", gap: "8px" },
	button: { padding: "4px 10px", fontSize: "12px" },
	note: { margin: 0, fontSize: "12px", opacity: 0.72 }
};

/**
 * Render the staged provider/model editor for one Config form.
 * @param props - `form` from the Plugins page owner plus `loadCatalog`.
 * @returns the card, or a note when the form is not served yet.
 */
function CompactionRouteCard(props) {
	const form = props.form;
	const state = form === undefined ? undefined : form.state;
	const value = state !== undefined && state.value !== null && typeof state.value === "object"
		? state.value
		: {};
	const storedProvider = typeof value.provider === "string" ? value.provider : "";
	const storedModel = typeof value.model === "string" ? value.model : "";
	const [catalog, setCatalog] = react.useState({ status: "loading", groups: [] });
	const [draft, setDraft] = react.useState(null);
	const [saving, setSaving] = react.useState(false);
	const [failed, setFailed] = react.useState(false);
	react.useEffect(() => {
		let live = true;
		props.loadCatalog().then((next) => { if (live) setCatalog(next); });
		return () => { live = false; };
	}, []);
	const h = react.createElement;
	const current = draft === null ? { provider: storedProvider, model: storedModel } : draft;
	const groups = Array.isArray(catalog.groups) ? catalog.groups : [];
	const group = groups.find((item) => item.id === current.provider);
	const models = group !== undefined && Array.isArray(group.models) ? group.models : [];
	const knownProvider = current.provider === "" || group !== undefined;
	const knownModel = current.model === "" || models.some((item) => item.id === current.model);
	const writable = state !== undefined && state.status === "ready" && state.writable === true;
	const dirty = current.provider !== storedProvider || current.model !== storedModel;
	const complete = current.provider === "" || current.model !== "";
	const save = () => {
		if (!writable || saving || !dirty || !complete) return;
		const provider = current.provider;
		const model = provider === "" ? "" : current.model;
		setSaving(true);
		setFailed(false);
		let pending;
		try {
			pending = form.mutate([
				{ op: "set", path: ["provider"], value: provider },
				{ op: "set", path: ["model"], value: model }
			], state.revision);
		} catch (error) {
			setSaving(false);
			setFailed(true);
			return;
		}
		Promise.resolve(pending).then((accepted) => {
			setSaving(false);
			if (accepted === false) setFailed(true);
			else setDraft(null);
		}, () => {
			setSaving(false);
			setFailed(true);
		});
	};
	if (form === undefined) {
		return h("p", { style: COMPACTION_ROUTE_STYLE.note },
			"压缩摘要模型：当前部署没有提供这条配置表单。");
	}
	return h("div", { style: COMPACTION_ROUTE_STYLE.card },
		h("div", { style: COMPACTION_ROUTE_STYLE.title }, "压缩摘要模型"),
		h("p", { style: COMPACTION_ROUTE_STYLE.hint },
			"上下文压缩时生成的摘要固定走这里的提供方与模型；留空（默认）则跟随当前会话模型，并复用它的前缀缓存。"),
		h("label", { style: COMPACTION_ROUTE_STYLE.row },
			h("span", { style: COMPACTION_ROUTE_STYLE.label }, "提供方"),
			h("select", {
				value: current.provider,
				disabled: !writable || saving,
				style: COMPACTION_ROUTE_STYLE.select,
				onChange: (event) => {
					const provider = event.target.value;
					setDraft({ provider, model: provider === current.provider ? current.model : "" });
					setFailed(false);
				}
			},
				h("option", { value: "" }, "跟随当前会话模型"),
				groups.map((item) => h("option", { key: item.id, value: item.id },
					typeof item.name === "string" && item.name !== "" ? item.name : item.id)),
				knownProvider ? null : h("option", { key: current.provider, value: current.provider },
					current.provider + "（当前不可用）")
			)
		),
		h("label", { style: COMPACTION_ROUTE_STYLE.row },
			h("span", { style: COMPACTION_ROUTE_STYLE.label }, "模型"),
			h("select", {
				value: current.model,
				disabled: !writable || saving || current.provider === "",
				style: COMPACTION_ROUTE_STYLE.select,
				onChange: (event) => {
					setDraft({ provider: current.provider, model: event.target.value });
					setFailed(false);
				}
			},
				h("option", { value: "" }, current.provider === "" ? "跟随当前会话模型" : "请选择模型"),
				models.map((item) => h("option", { key: item.id, value: item.id },
					typeof item.name === "string" && item.name !== "" ? item.name : item.id)),
				knownModel ? null : h("option", { key: current.model, value: current.model },
					current.model + "（当前不可用）")
			)
		),
		catalog.status === "error"
			? h("p", { style: COMPACTION_ROUTE_STYLE.note }, "模型目录加载失败，只能保留已配置的取值。")
			: null,
		writable
			? null
			: h("p", { style: COMPACTION_ROUTE_STYLE.note },
				state !== undefined && state.status === "ready" ? "当前配置不可写。" : "配置尚未就绪。"),
		h("div", { style: COMPACTION_ROUTE_STYLE.actions },
			h("button", {
				type: "button",
				style: COMPACTION_ROUTE_STYLE.button,
				disabled: !writable || saving || !dirty || !complete,
				onClick: save
			}, saving ? "保存中…" : "保存"),
			h("button", {
				type: "button",
				style: COMPACTION_ROUTE_STYLE.button,
				disabled: !writable || saving || !dirty,
				onClick: () => { setDraft(null); setFailed(false); }
			}, "放弃"),
			failed ? h("span", { style: COMPACTION_ROUTE_STYLE.note }, "保存失败，请重试。") : null
		)
	);
}

/**
 * Contribute the compaction-summary form to this bundle's row page.
 * @param ctx - client root context, whose `remote.session` answers the catalog.
 */
function installCompactionRouteCard(ctx) {
	const loadCatalog = async () => {
		try {
			const response = await ctx.remote.session.modelCatalog();
			if (!response || response.ok !== true) return { status: "error", groups: [] };
			const groups = response.value !== null && typeof response.value === "object"
				&& Array.isArray(response.value.groups)
				? response.value.groups
				: [];
			return { status: "ready", groups };
		} catch (error) {
			console.warn("[dsh-custom-desktop] model catalog failed:", error);
			return { status: "error", groups: [] };
		}
	};
	const Card = (props) => props.view === "summary"
		? null
		: react.createElement(CompactionRouteCard, { form: props.form, loadCatalog });
	ctx.inject(["slots"], (scope) => {
		scope.effect(() => scope.slots.inject("plugins.row.config", () => scope.slots.register({
			name: "plugins.row.config",
			key: "dsh-custom-desktop#custom-desktop"
		}, Card)), "custom-desktop: compaction summary route card");
	});
}
//#endregion
