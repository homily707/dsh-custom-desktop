/**
 * Host half of the optional compaction-summary route.
 *
 * Compaction's summarization call is a hand-built `ctx.llm.stream()` request
 * carrying `purpose: 'compaction'`, so it crosses the Host `llm/stream`
 * waterfall before the adapter resolves. The two volatile fields below name an
 * exact provider/model route for that auxiliary call; leaving either empty keeps
 * the upstream behaviour of following the conversation's own routed model.
 *
 * A configured route gives up the summarizer's prefix-cache reuse (the replayed
 * history is no longer the conversation's own prefix) and must be able to read
 * the replayed messages, including their image references.
 */
import Schema from "@deepseek-ai/schemastery";

export const Config = Schema.object({
  provider: Schema.string().default("")
    .description("压缩摘要请求的提供方；留空则跟随当前会话模型")
    .volatile(),
  model: Schema.string().default("")
    .description("压缩摘要请求的模型标识；留空则跟随当前会话模型")
    .volatile()
});

/**
 * Route compaction summarization calls to the configured provider/model.
 *
 * Loop-built conversation requests arrive deep-frozen, so this listener only
 * rewrites the hand-built auxiliary request and reports when a future runtime
 * freezes it too, instead of silently doing nothing.
 *
 * @param ctx - the Host plugin context.
 * @param config - the resolved plugin config, whose fields are volatile.
 * @returns the listener disposer owned by the calling fiber.
 */
export function installCompactionRoute(ctx, config) {
  return ctx.on("llm/stream", (options, next) => {
    if (options.purpose !== "compaction") return next();
    const provider = typeof config?.provider?.get === "function" ? config.provider.get() : "";
    const model = typeof config?.model?.get === "function" ? config.model.get() : "";
    if (!provider || !model) return next();
    if (Object.isFrozen(options)) {
      ctx.logger?.warn?.("custom-desktop: compaction request is frozen; summary route skipped");
      return next();
    }
    options.provider = provider;
    options.model = model;
    return next();
  }, { global: true });
}
