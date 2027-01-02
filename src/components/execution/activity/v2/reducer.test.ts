import { describe, expect, it } from "vitest";
import { activityReducer } from "../activityReducer";
import { subagentCardId } from "../subagentReducer";
import { INITIAL_ACTIVITY_STATE, type ActivityState, type SessionUpdatePayload } from "../types";
import { backgroundRows } from "./background";
import { terminalText } from "./terminal";

type Update = Record<string, unknown>;

function apply(updates: Update[], from: ActivityState = INITIAL_ACTIVITY_STATE): ActivityState {
  return updates.reduce<ActivityState>((state, update) => {
    const raw = { protocolVersion: 2, ...update };
    const payload = raw as unknown as SessionUpdatePayload;
    return activityReducer(state, { type: "event", payload, raw });
  }, from);
}

const text = (value: string) => ({ type: "text", text: value });
const chunk = (sessionUpdate: string, messageId: string, value: string) => ({
  sessionUpdate,
  messageId,
  content: text(value),
});
const call = (fields: Update) => ({
  sessionUpdate: "tool_call_update",
  toolCallId: "t1",
  ...fields,
});
const shown = (state: ActivityState) =>
  state.items.map(({ type, item }) => {
    const { text, content, title } = item as Record<string, unknown>;
    return [type, text ?? title ?? content];
  });
const t1 = (state: ActivityState) => state.toolCallMap.get("t1")!;

describe("v2 messages", () => {
  it("streams interleaved messages into their own places", () => {
    const state = apply([
      chunk("agent_thought_chunk", "a", "hm"),
      chunk("agent_message_chunk", "a", "one "),
      call({ title: "Read", status: "pending" }),
      chunk("agent_message_chunk", "b", "two"),
      chunk("agent_message_chunk", "a", "more"),
    ]);
    expect(shown(state)).toEqual([
      ["thinking", "hm"],
      ["message", "one more"],
      ["toolCall", "Read"],
      ["message", "two"],
    ]);
  });

  it("replaces a message, and takes back one that is emptied", () => {
    const streamed = apply([
      chunk("agent_message_chunk", "a", "draft"),
      chunk("agent_message_chunk", "b", "kept"),
    ]);
    const whole = { sessionUpdate: "agent_message", messageId: "a" };
    const replaced = apply([{ ...whole, content: [text("final"), text(".")] }], streamed);
    expect(shown(replaced)).toEqual([
      ["message", "final."],
      ["message", "kept"],
    ]);
    // The untouched message keeps its identity, which is what saves its row a redraw.
    expect(replaced.items[1]).toBe(streamed.items[1]);
    expect(apply([{ ...whole, _meta: { a: 1 } }], streamed)).toBe(streamed);
    expect(shown(apply([{ ...whole, content: null }], streamed))).toEqual([["message", "kept"]]);
  });

  it("replays messages that open empty and are then filled", () => {
    const state = apply([
      { sessionUpdate: "user_message", messageId: "u", content: [] },
      chunk("user_message_chunk", "u", "look at "),
      { ...chunk("user_message_chunk", "u", ""), content: { type: "resource_link", name: "a.ts" } },
      { sessionUpdate: "agent_message", messageId: "a", content: [] },
      chunk("agent_message_chunk", "a", "done"),
    ]);
    const blocks = [text("look at "), { type: "resource_link", name: "a.ts" }];
    expect(shown(state)).toEqual([
      ["userMessage", JSON.stringify(blocks)],
      ["message", "done"],
    ]);
    expect(state.lastUserMessageId).toBe(state.items[0].item && (state.items[0].item as any).id);
  });
});

describe("v2 tool calls", () => {
  const path = "C:\\work\\hello.txt";
  const quoted = '"C:\\\\work\\\\hello.txt"';
  const diff = {
    type: "diff",
    changes: [{ operation: "modify", path, fileType: "text" }],
    patch: {
      format: "git_patch",
      text: `diff --git ${quoted} ${quoted}\n--- ${quoted}\n+++ ${quoted}\n@@ -1 +1,2 @@\n-hi\n+hello\n+--- you\n`,
    },
  };

  it("is made by its first update and patched by the later ones", () => {
    const first = call({
      name: "Edit",
      title: "Edit",
      kind: "edit",
      status: "pending",
      rawInput: {},
      _meta: { a: 1, b: 2 },
    });
    let state = apply([first, call({ title: "Edit hello.txt", rawInput: { file_path: path } })]);
    expect(t1(state)).toMatchObject({ title: "Edit hello.txt", kind: "edit", status: "pending" });
    expect(t1(state).meta).toMatchObject({ toolName: "Edit", filePath: path });

    state = apply([call({ content: [diff], _meta: { b: null, c: 3 } })], state);
    expect(t1(state).content).toEqual([
      {
        type: "patch",
        files: [{ path, note: undefined, lines: ["@@ -1 +1,2 @@", "-hi", "+hello", "+--- you"] }],
      },
    ]);
    expect(t1(state).meta).toMatchObject({ linesAdded: 2, linesRemoved: 1 });
    expect(t1(state).source?._meta).toEqual({ a: 1, c: 3 });

    state = apply([call({ status: "completed", rawOutput: "The file was updated" })], state);
    expect(t1(state).status).toBe("completed");
    // The diff says it, and the text would be kept for nothing.
    expect(t1(state).meta?.output).toBeUndefined();
    expect(state.items).toHaveLength(1);
    expect(state.items[0].item).toBe(t1(state));
  });

  it("appends streamed content and falls back to the raw output without any", () => {
    const content = { type: "content", content: text("a") };
    const state = apply([
      call({ status: "in_progress" }),
      { sessionUpdate: "tool_call_content_chunk", toolCallId: "t1", content },
      { sessionUpdate: "tool_call_content_chunk", toolCallId: "t1", content },
    ]);
    expect(t1(state).content).toEqual([content, content]);
    const cleared = apply([call({ content: null, rawOutput: "raw" })], state);
    expect(t1(cleared).meta?.output).toBe("raw");
  });

  it("knows every status, and takes a new one for work under way", () => {
    for (const [status, expected] of [
      ["failed", "error"],
      ["cancelled", "interrupted"],
      ["paused", "paused"],
      ["_later", "in_progress"],
      [null, "pending"],
    ]) {
      expect(t1(apply([call({ status })])).status).toBe(expected);
    }
  });

  it("leaves a paused call alone when the turn ends, and not when the session does", () => {
    const state = apply([call({ status: "paused" })]);
    expect(t1(activityReducer(state, { type: "turn_ended" })).status).toBe("paused");
    expect(t1(activityReducer(state, { type: "session_ended" })).status).toBe("interrupted");
  });

  it("shows no row for a call whose result is elsewhere", () => {
    expect(apply([call({ name: "mcp__maestro__canvas_create" })]).items).toEqual([]);
  });

  it("names the plan that a call presents", () => {
    const state = apply([call({ title: "Ready to code?", rawInput: { plan: "# Do it\n" } })]);
    expect(state.planTitle).toBe("Do it");
  });
});

describe("v2 terminals", () => {
  const terminal = (fields: Update) => ({
    sessionUpdate: "terminal_update",
    terminalId: "x",
    ...fields,
  });
  const output = (bytes: string) => ({
    sessionUpdate: "terminal_output_chunk",
    terminalId: "x",
    data: btoa(bytes),
  });

  it("shows what a command prints in the call that runs it", () => {
    let state = apply([
      terminal({ command: "ls" }),
      call({ title: "ls", kind: "execute", content: [{ type: "terminal", terminalId: "x" }] }),
    ]);
    const row = state.items[0];
    // An é whose two bytes come in different chunks.
    state = apply([output("caf\xc3"), output("\xa9\n")], state);
    expect(state.items[0]).not.toBe(row);
    const [content] = t1(state).content;
    expect(content).toMatchObject({ type: "terminal", command: undefined });
    expect(terminalText((content as { output: string }).output)).toBe("café");

    state = apply(
      [terminal({ output: { data: btoa("all") }, exitStatus: { exitCode: 2 } })],
      state,
    );
    expect(t1(state).content[0]).toMatchObject({ output: "all", exit: { exitCode: 2 } });
    // The title no longer says what ran.
    state = apply([call({ title: "List files" })], state);
    expect(t1(state).content[0]).toMatchObject({ command: "ls", output: "all" });
  });

  it("keeps the end of a long output, and survives data that is not base64", () => {
    const long = `${"a".repeat(99)}\n`.repeat(3_000);
    const state = apply([output(long), output("end"), { ...output(""), data: "%" }]);
    const kept = state.agentTerminals.get("x")!.output;
    expect(kept.length).toBeLessThanOrEqual(100_003);
    expect(kept.startsWith("aaa")).toBe(true);
    expect(kept.endsWith("a\nend")).toBe(true);
  });

  it("reads output as plain text", () => {
    expect(terminalText("\x1b[32mok\x1b[0m\r\n10%\r90%\r100%\r\n\x1b]0;title\x07done\r\n")).toBe(
      "ok\n100%\ndone",
    );
  });
});

describe("v2 subagents", () => {
  it("files a child's calls, output and report under its card", () => {
    const of = (update: Update) => ({ ...update, childSessionId: "c" });
    const state = apply([
      call({ title: "mine" }),
      of(call({ title: "its", kind: "execute", content: [{ type: "terminal", terminalId: "x" }] })),
      of({ sessionUpdate: "terminal_output_chunk", terminalId: "x", data: btoa("hey") }),
      of(call({ status: "completed" })),
      of(chunk("agent_message_chunk", "m", "draft")),
      of({ sessionUpdate: "agent_message", messageId: "m", content: [text("report")] }),
      of(chunk("user_message_chunk", "u", "a prompt")),
    ]);
    expect(shown(state)).toEqual([
      ["toolCall", "mine"],
      ["toolCall", "Subagent"],
    ]);
    const card = state.toolCallMap.get(subagentCardId("c"))!;
    expect(card.childToolCallIds).toEqual(["c/t1"]);
    expect(card.content).toEqual([{ type: "content", content: text("report") }]);
    expect(state.toolCallMap.get("c/t1")).toMatchObject({
      title: "its",
      status: "completed",
      parentToolCallId: card.toolCallId,
      content: [{ type: "terminal", output: "hey" }],
    });
    expect(t1(state).title).toBe("mine");
  });
});

describe("messages sent while the agent works", () => {
  // Maestro's own payloads, which carry no protocol version.
  const own = (from: ActivityState, ...updates: Update[]) =>
    updates.reduce<ActivityState>((state, raw) => {
      const payload = raw as unknown as SessionUpdatePayload;
      return activityReducer(state, { type: "event", payload, raw });
    }, from);
  const sent = { sessionUpdate: "user_message", content: "also", sentAt: 1, waitingId: "w" };

  it("wait outside the transcript, and join it where the agent read them", () => {
    const waiting = own(apply([chunk("agent_message_chunk", "a", "one")]), sent);
    expect(waiting.speaksV2).toBe(true);
    expect(shown(waiting)).toEqual([["message", "one"]]);

    const more = apply([chunk("agent_message_chunk", "b", "two")], waiting);
    const taken = own(more, { sessionUpdate: "prompt_taken", waitingId: "w" });
    expect(shown(taken)[2]).toEqual(["userMessage", "also"]);
    expect(taken.waitingPrompts).toEqual([]);
  });

  it("are kept when dropped until their text is back in the composer", () => {
    const dropped = own(INITIAL_ACTIVITY_STATE, sent, {
      sessionUpdate: "prompt_dropped",
      waitingId: "w",
    });
    expect(dropped.items).toEqual([]);
    expect(dropped.waitingPrompts[0]).toMatchObject({ waitingId: "w", dropped: true });
    const forgotten = activityReducer(dropped, { type: "forget_waiting", waitingId: "w" });
    expect(forgotten.waitingPrompts).toEqual([]);
  });
});

describe("background work", () => {
  const list = (...background: Update[]) => ({ sessionUpdate: "background_update", background });
  const shell = (fields: Update) => ({
    sessionUpdate: "terminal_update",
    terminalId: "s1",
    ...fields,
  });

  it("outlives the turn, and lists what can be stopped by its own id", () => {
    const listed = apply([
      shell({ command: "bun run dev", capabilities: { cancel: {} } }),
      call({
        title: "Dev server",
        status: "in_progress",
        content: [{ type: "terminal", terminalId: "s1" }],
      }),
      { ...call({ title: "Other", status: "in_progress" }), toolCallId: "t2" },
      list({ type: "terminal", terminalId: "s1" }, { type: "tool_call", toolCallId: "t3" }),
    ]);
    const ended = activityReducer(listed, { type: "turn_ended" });
    expect(t1(ended).status).toBe("in_progress");
    expect(ended.toolCallMap.get("t2")!.status).toBe("interrupted");
    expect(backgroundRows(ended)).toMatchObject([
      { title: "bun run dev", target: { Terminal: "s1" } },
      { title: "Tool call", target: null },
    ]);

    // The same entry keeps its start, and a shorter list takes the rest away.
    const shorter = apply([list({ type: "terminal", terminalId: "s1" })], ended);
    expect(shorter.background).toEqual([ended.background![0]]);
    const unstoppable = apply([shell({ capabilities: null })], shorter);
    expect(backgroundRows(unstoppable)[0].target).toBeNull();
    expect(activityReducer(shorter, { type: "session_ended" }).background).toBeNull();
  });
});
