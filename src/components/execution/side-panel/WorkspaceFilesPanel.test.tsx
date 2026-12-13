import { cloneElement, useEffect, type ReactElement, type ReactNode } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { openFileWithConnection } from "@/services/connection.service";
import type { ConnectionKey } from "@/types/bindings";

const readFile = vi.fn();
const writeFile = vi.fn();
const listContents = vi.fn();
const listWorkspaceFiles = vi.fn();
const deleteFile = vi.fn();
const renameFile = vi.fn();
const createFileAt = vi.fn();
const createDirectoryAt = vi.fn();
const getSettings = vi.fn();
const saveSettings = vi.fn();

vi.mock("@/lib/tauri-utils", () => ({
  api: {
    readFile: (...a: unknown[]) => readFile(...a),
    readFileBinary: () => Promise.resolve(""),
    writeFile: (...a: unknown[]) => writeFile(...a),
    listContents: (...a: unknown[]) => listContents(...a),
    listWorkspaceFiles: (...a: unknown[]) => listWorkspaceFiles(...a),
    deleteFile: (...a: unknown[]) => deleteFile(...a),
    renameFile: (...a: unknown[]) => renameFile(...a),
    createFileAt: (...a: unknown[]) => createFileAt(...a),
    createDirectoryAt: (...a: unknown[]) => createDirectoryAt(...a),
    getSettings: (...a: unknown[]) => getSettings(...a),
    saveSettings: (...a: unknown[]) => saveSettings(...a),
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

vi.mock("@/services/connection.service", async (importOriginal) => ({
  ...(await importOriginal()),
  openFileWithConnection: vi.fn(),
  downloadFileToFolder: vi.fn(),
  opensViaHostCopy: () => false,
}));

// Markdown and the mime branches pull in the highlighter and react-markdown; none of that is what these
// tests are about.
vi.mock("./WorkspaceFileContent", () => ({
  WorkspaceFileContent: ({ content, fileName }: { content: string | null; fileName: string }) => (
    <div data-testid="read-view">
      {fileName}:{content}
    </div>
  ),
}));

// CodeMirror has its own suite (FileEditor.test.tsx). A textarea gives these tests the same
// contract — a document in, edits and Ctrl+S out — without its measuring machinery.
//
// The same component renders both modes now, so the mock has to as well: read-only stands in for
// what `WorkspaceFileContent` used to show for a plain text file, under the same test id, which is
// what lets the assertions below stay about behaviour rather than about which component won.
let editorMountCount = 0;
vi.mock("./FileEditor", () => ({
  FileEditor: ({
    doc,
    docEpoch,
    fileName,
    readOnly,
    onChange,
    onSave,
    revealLines,
  }: {
    doc: string;
    docEpoch: number;
    fileName: string;
    readOnly?: boolean;
    onChange: (v: string) => void;
    onSave: () => void;
    revealLines?: { from: number; to: number };
  }) => {
    useEffect(() => {
      editorMountCount += 1;
    }, []);
    if (readOnly) {
      return (
        <div
          data-testid="read-view"
          data-reveal={revealLines ? `${revealLines.from}-${revealLines.to}` : undefined}
          // As CodeMirror does: it handles a press itself, so the browser focuses nothing.
          onMouseDown={(e) => e.preventDefault()}
        >
          {fileName}:{doc}
        </div>
      );
    }
    return (
      <div>
        <textarea
          data-testid="editor"
          data-epoch={docEpoch}
          defaultValue={doc}
          key={docEpoch}
          onChange={(e) => onChange(e.target.value)}
        />
        <button onClick={onSave}>editor-save</button>
      </div>
    );
  },
}));

// Every trigger here wraps a `render` element, so drawing that element alone keeps the buttons and
// their names. base-ui's tooltip state re-rendered the whole panel 8-14 times per click, which was
// most of what this file spent on clicking.
vi.mock("@/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ render, children }: { render: ReactElement; children?: ReactNode }) =>
    cloneElement(render, undefined, children),
  TooltipContent: () => null,
}));

// happy-dom's ResizeObserver never fires, so the panel would never learn a width. This records the
// observed elements and lets a test drive them, which is the only way to exercise the width-based
// collapse without a real layout engine.
//
// Only the panel's own element is ever notified: `ResizablePanelGroup` installs an observer too,
// and handing its callback a stub entry crashes inside the library.
type Observed = { element: Element; notify: (width: number) => void };
const observed = new Set<Observed>();

class TestResizeObserver {
  callback: (entries: Array<{ contentRect: { width: number } }>) => void;
  mine = new Set<Observed>();

  constructor(callback: (entries: Array<{ contentRect: { width: number } }>) => void) {
    this.callback = callback;
  }

  observe(element: Element) {
    const entry: Observed = {
      element,
      notify: (width) => this.callback([{ contentRect: { width } }]),
    };
    this.mine.add(entry);
    observed.add(entry);
  }

  disconnect() {
    for (const entry of this.mine) observed.delete(entry);
    this.mine.clear();
  }

  unobserve() {}
}
vi.stubGlobal("ResizeObserver", TestResizeObserver);

function resizeEditArea(width: number) {
  act(() => {
    for (const { element, notify } of observed) {
      if (element.getAttribute("data-slot") === "markdown-edit-area") notify(width);
    }
  });
}

function resizeFilesGrid(width: number) {
  act(() => {
    for (const { element, notify } of observed) {
      if (element.getAttribute("data-slot") === "files-grid") notify(width);
    }
  });
}

import { WorkspaceFilesPanel } from "./WorkspaceFilesPanel";

const CONNECTION = { type: "local" } as unknown as ConnectionKey;
const WORKSPACE = "/work/repo";

let nonce = 0;
function request(path: string, lines?: { from: number; to: number }) {
  nonce += 1;
  return { path, lines, nonce };
}

function renderPanel(props: Partial<Parameters<typeof WorkspaceFilesPanel>[0]> = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const utils = render(
    <QueryClientProvider client={client}>
      <WorkspaceFilesPanel
        workspacePath={WORKSPACE}
        connection={CONNECTION}
        openRequest={request("src/main.ts")}
        {...props}
      />
    </QueryClientProvider>,
  );
  return utils;
}

async function enterEditMode() {
  await waitFor(() => expect(screen.getByTestId("read-view")).toHaveTextContent("original"));
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  await waitFor(() => expect(screen.getByTestId("editor")).toBeInTheDocument());
}

// One change event: the editor is a mocked textarea, so typing key by key tested nothing more and
// re-rendered the whole panel once per character.
function typeDraft(text: string) {
  fireEvent.change(screen.getByTestId("editor"), { target: { value: text } });
}

beforeEach(() => {
  vi.clearAllMocks();
  // `useReviewPanelLayout` remembers whether the file list is open, so a test that closes it would
  // otherwise open the next one with it shut.
  localStorage.clear();
  editorMountCount = 0;
  readFile.mockResolvedValue("original");
  writeFile.mockResolvedValue(null);
  listContents.mockResolvedValue([]);
  listWorkspaceFiles.mockResolvedValue([]);
  getSettings.mockResolvedValue({ markdown_edit_layout: null, updated_at: "now" });
  saveSettings.mockResolvedValue(null);
});

describe("WorkspaceFilesPanel edit mode", () => {
  it("shows the file read-only until editing is asked for", async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByTestId("read-view")).toHaveTextContent("original"));
    expect(screen.queryByTestId("editor")).toBeNull();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
  });

  /**
   * Both modes are the same editor, which is what makes them agree about colour. If the toggle
   * remounted it, the scroll position would reset on every entry to edit mode and the two views
   * would be free to drift apart again.
   */
  it("switches into edit mode without remounting the editor", async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByTestId("read-view")).toHaveTextContent("original"));
    const mountsAfterRead = editorMountCount;
    expect(mountsAfterRead).toBe(1);

    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await waitFor(() => expect(screen.getByTestId("editor")).toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.getByTestId("read-view")).toBeInTheDocument());

    expect(editorMountCount).toBe(mountsAfterRead);
  });

  /**
   * The read view renders these through a mime branch and never loads text for them; an editor
   * would open empty and its save would truncate the real file.
   */
  it("offers no editing for a binary file", async () => {
    renderPanel({ openRequest: request("docs/diagram.png") });
    await waitFor(() => expect(screen.getByTestId("read-view")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("writes the draft when the file has not changed underneath", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("edited");

    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(writeFile).toHaveBeenCalledWith(CONNECTION, `${WORKSPACE}/src/main.ts`, "edited"),
    );
  });

  it("saves from the editor's own Ctrl+S binding", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("edited");

    await userEvent.click(screen.getByRole("button", { name: "editor-save" }));

    await waitFor(() => expect(writeFile).toHaveBeenCalledTimes(1));
  });

  it("re-reads before writing, so it is never working from the polled copy", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("edited");
    readFile.mockClear();

    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(readFile).toHaveBeenCalled());
    expect(writeFile).toHaveBeenCalled();
  });

  /**
   * The agent happened to write exactly what the user typed. Raising a conflict here would ask
   * them to choose between two identical files.
   */
  it("writes nothing when the draft already matches what is on disk", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("agent wrote this");
    readFile.mockResolvedValue("agent wrote this");

    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(readFile).toHaveBeenCalled());
    expect(writeFile).not.toHaveBeenCalled();
    expect(screen.queryByText(/changed while you were editing/i)).toBeNull();
  });

  /**
   * `disabled` on a base-ui TooltipTrigger does not reach the DOM, so the button is genuinely
   * clickable with nothing to save — and a save on a clean buffer would compare a stale baseline
   * against disk and raise a conflict dialog over an edit that was never made.
   */
  it("does nothing when saving a buffer that was never edited", async () => {
    renderPanel();
    await enterEditMode();
    readFile.mockClear();
    readFile.mockResolvedValue("someone else's rewrite");

    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(writeFile).not.toHaveBeenCalled();
    expect(screen.queryByText(/changed while you were editing/i)).toBeNull();
  });

  /**
   * "Cancel" was wrong on a clean buffer — nothing was being cancelled. One X now serves both,
   * and the name follows the buffer so it always says what pressing it will do.
   */
  it("names the exit for what it will do to the buffer", async () => {
    renderPanel();
    await enterEditMode();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();

    typeDraft("edited");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Discard" })).toBeInTheDocument(),
    );
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  /**
   * Also reported from real use. This is the base-ui gap: `disabled` on a `TooltipTrigger`
   * becomes `data-trigger-disabled` and never reaches the DOM, so the previous Save button looked
   * and behaved enabled with nothing to save. A plain `<button>` is what makes this assertion
   * possible at all.
   */
  it("disables Save until something has actually changed", async () => {
    renderPanel();
    await enterEditMode();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    typeDraft("edited");
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
  });

  it("disables Save again once the draft is written", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("edited");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled());
  });

  it("surfaces a failed write instead of pretending it saved", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("edited");
    writeFile.mockRejectedValue(new Error("Permission denied (os error 13)"));

    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.getByText(/Permission denied/)).toBeInTheDocument());
    // Still dirty, still editing — the user has not lost their work.
    expect(screen.getByTestId("editor")).toBeInTheDocument();
  });

  it("warns while the agent is running, because it may be writing the same file", async () => {
    renderPanel({ isProcessing: true });
    await enterEditMode();
    expect(screen.getByText(/agent is running/i)).toBeInTheDocument();
  });

  it("does not warn when the session is idle", async () => {
    renderPanel({ isProcessing: false });
    await enterEditMode();
    expect(screen.queryByText(/agent is running/i)).toBeNull();
  });
});

/**
 * The pin is gone: `ReviewLayout` decides from a measured width whether the list is a column or
 * an overlay, which is the choice the pin was being asked to make by hand.
 */
describe("WorkspaceFilesPanel keyboard shortcuts", () => {
  it("enters edit mode on Ctrl+E in the file", async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByTestId("read-view")).toHaveTextContent("original"));
    fireEvent.keyDown(screen.getByTestId("read-view"), { key: "e", ctrlKey: true });
    expect(await screen.findByTestId("editor")).toBeInTheDocument();
  });

  /** The shortcuts are reached by clicking the file, which CodeMirror does not focus when read-only. */
  it("takes the keys of a file clicked into, read-only as it is", async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByTestId("read-view")).toHaveTextContent("original"));
    await userEvent.click(screen.getByTestId("read-view"));
    await userEvent.keyboard("{Control>}e{/Control}");
    expect(await screen.findByTestId("editor")).toBeInTheDocument();
  });

  it("leaves edit mode on Esc when nothing was changed", async () => {
    renderPanel();
    await enterEditMode();
    fireEvent.keyDown(screen.getByTestId("editor"), { key: "Escape" });
    expect(await screen.findByTestId("read-view")).toBeInTheDocument();
  });

  /**
   * The Esc goes no further than the pane: the prompt it opens listens for Escape on the document,
   * and would close on the very key that opened it.
   */
  it("asks before Esc drops an unsaved draft, and keeps it on Keep editing", async () => {
    const onDocument = vi.fn();
    document.addEventListener("keydown", onDocument);
    renderPanel();
    await enterEditMode();
    typeDraft("edited");
    fireEvent.keyDown(screen.getByTestId("editor"), { key: "Escape" });
    document.removeEventListener("keydown", onDocument);
    expect(onDocument).not.toHaveBeenCalled();

    expect(await screen.findByText("Discard unsaved changes?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByTestId("editor")).toHaveValue("edited");
  });

  /** Leaving the editor takes the focus out of it; the file keeps it, so the keys go on working. */
  it("keeps the keys on the file after Esc, so Ctrl+E edits again", async () => {
    renderPanel();
    await enterEditMode();
    await userEvent.click(screen.getByTestId("editor"));
    await userEvent.keyboard("{Escape}");
    await screen.findByTestId("read-view");

    await userEvent.keyboard("{Control>}e{/Control}");

    expect(await screen.findByTestId("editor")).toBeInTheDocument();
  });

  /** Ctrl+C is the editor's copy; it never leaves edit mode. */
  it("stays in edit mode on Ctrl+C", async () => {
    renderPanel();
    await enterEditMode();
    fireEvent.keyDown(screen.getByTestId("editor"), { key: "c", ctrlKey: true });
    expect(screen.getByTestId("editor")).toBeInTheDocument();
  });

  it("opens the file in the default application on Ctrl+O, from the file or its tab", async () => {
    vi.mocked(openFileWithConnection).mockResolvedValue(undefined);
    renderPanel();
    await waitFor(() => expect(screen.getByTestId("read-view")).toHaveTextContent("original"));
    fireEvent.keyDown(screen.getByTestId("read-view"), { key: "o", ctrlKey: true });
    fireEvent.keyDown(screen.getByRole("tab", { name: /main\.ts/ }), { key: "o", ctrlKey: true });

    expect(openFileWithConnection).toHaveBeenCalledTimes(2);
    expect(openFileWithConnection).toHaveBeenCalledWith(
      CONNECTION,
      `${WORKSPACE}/src/main.ts`,
      expect.anything(),
    );
  });
});

describe("WorkspaceFilesPanel file list", () => {
  beforeEach(() => {
    listContents.mockImplementation((_conn: unknown, path: string) =>
      Promise.resolve(path === WORKSPACE ? [{ name: "src", is_dir: true }] : []),
    );
  });

  it("offers no pin", async () => {
    renderPanel();
    await screen.findByRole("button", { name: "Hide file list" });
    expect(screen.queryByRole("button", { name: /pin/i })).toBeNull();
  });

  /** The panes hold the drafts, and the list moving them about in the layout must not remount them. */
  it("keeps an unsaved draft when the list is hidden and shown again", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("edited");

    await userEvent.click(screen.getByRole("button", { name: "Hide file list" }));
    expect(screen.getByTestId("editor")).toHaveValue("edited");
    await userEvent.click(screen.getByRole("button", { name: "Show file list" }));
    expect(screen.getByTestId("editor")).toHaveValue("edited");
  });

  it("hides and shows the list from the one toggle", async () => {
    renderPanel();
    expect(await screen.findByText("src")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Hide file list" }));

    await waitFor(() => expect(screen.queryByText("src")).toBeNull());

    await userEvent.click(screen.getByRole("button", { name: "Show file list" }));

    expect(await screen.findByText("src")).toBeInTheDocument();
  });

  /**
   * The create and visibility actions arrive and leave with the list they act on — pointing them
   * at a folder nobody can see is worse than not offering them.
   */
  it("mounts the create actions only while the list is open", async () => {
    renderPanel();
    expect(await screen.findByRole("button", { name: /^New file in/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Hide file list" }));

    await waitFor(() => expect(screen.queryByRole("button", { name: /^New file in/ })).toBeNull());
    expect(screen.queryByRole("button", { name: /hidden files/ })).toBeNull();
  });
});

/**
 * Reported from real use: the create actions act on a folder, but nothing on screen said which
 * one. The tree now highlights it and every affordance names it.
 */
describe("WorkspaceFilesPanel create destination", () => {
  beforeEach(() => {
    listContents.mockImplementation((_conn: unknown, path: string) =>
      Promise.resolve(
        path === WORKSPACE
          ? [
              { name: "src", is_dir: true },
              { name: "root.md", is_dir: false },
            ]
          : [{ name: "main.ts", is_dir: false }],
      ),
    );
  });

  it("names the workspace root as the destination before any folder is picked", async () => {
    renderPanel({ openRequest: undefined });

    expect(
      await screen.findByRole("button", { name: "New file in the workspace root" }),
    ).toBeInTheDocument();
  });

  it("retargets the create buttons at a folder once it is clicked", async () => {
    renderPanel({ openRequest: undefined });
    await userEvent.click(await screen.findByRole("button", { name: /src/ }));

    expect(await screen.findByRole("button", { name: "New file in src" })).toBeInTheDocument();
  });

  it("spells out the destination in the create dialog", async () => {
    renderPanel({ openRequest: undefined });
    await userEvent.click(await screen.findByRole("button", { name: /src/ }));
    await userEvent.click(await screen.findByRole("button", { name: "New file in src" }));

    expect(await screen.findByText(/Created in src/)).toBeInTheDocument();
  });

  /**
   * A folder highlight left over from an earlier click read as if that folder were still selected
   * while a file elsewhere was open. Opening a file moves the highlight to its own parent.
   */
  it("moves the highlight to the parent of the file that is opened", async () => {
    renderPanel({ openRequest: undefined });
    await userEvent.click(await screen.findByRole("button", { name: /src/ }));
    expect(await screen.findByRole("button", { name: "New file in src" })).toBeInTheDocument();

    await userEvent.click(await screen.findByRole("button", { name: /root.md/ }));

    expect(
      await screen.findByRole("button", { name: "New file in the workspace root" }),
    ).toBeInTheDocument();
  });

  /** Only the direct parent used to take the accent, which lost the path a file sits on. */
  it("highlights every folder above the opened file, and no other", async () => {
    listContents.mockImplementation((_conn: unknown, path: string) =>
      Promise.resolve(
        {
          [WORKSPACE]: [
            { name: "src", is_dir: true },
            { name: "docs", is_dir: true },
          ],
          [`${WORKSPACE}/src`]: [{ name: "lib", is_dir: true }],
          [`${WORKSPACE}/src/lib`]: [{ name: "deep.ts", is_dir: false }],
        }[path] ?? [],
      ),
    );
    renderPanel({ openRequest: undefined });
    await userEvent.click(await screen.findByRole("button", { name: "src" }));
    await userEvent.click(await screen.findByRole("button", { name: "lib" }));
    await userEvent.click(await screen.findByRole("button", { name: "deep.ts" }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "src" })).toHaveClass("text-accent"),
    );
    expect(screen.getByRole("button", { name: "lib" })).toHaveClass("text-accent");
    expect(screen.getByRole("button", { name: "docs" })).not.toHaveClass("text-accent");
  });

  /** Clicking another folder used to take the accent off the open file's path. */
  it("keeps the open file's folders highlighted, collapsed or not", async () => {
    listContents.mockImplementation((_conn: unknown, path: string) =>
      Promise.resolve(
        {
          [WORKSPACE]: [
            { name: "src", is_dir: true },
            { name: "docs", is_dir: true },
          ],
          [`${WORKSPACE}/src`]: [{ name: "lib", is_dir: true }],
        }[path] ?? [],
      ),
    );
    renderPanel({ openRequest: request("src/lib/deep.ts") });
    await userEvent.click(await screen.findByRole("button", { name: "docs" }));

    expect(screen.getByRole("button", { name: "src" })).toHaveClass("text-accent");
    expect(screen.getByRole("button", { name: "docs" })).toHaveClass("text-accent");
  });

  it("reveals the open file: expands its folders and focuses its row", async () => {
    listContents.mockImplementation((_conn: unknown, path: string) =>
      Promise.resolve(
        {
          [WORKSPACE]: [{ name: "src", is_dir: true }],
          [`${WORKSPACE}/src`]: [{ name: "lib", is_dir: true }],
          [`${WORKSPACE}/src/lib`]: [{ name: "deep.ts", is_dir: false }],
        }[path] ?? [],
      ),
    );
    renderPanel({ openRequest: request("src/lib/deep.ts") });
    resizeFilesGrid(1600);
    const reveal = await screen.findByRole("button", { name: "Reveal open file" });
    expect(reveal).toBeEnabled();
    expect(screen.queryByRole("button", { name: "deep.ts" })).not.toBeInTheDocument();

    await userEvent.click(reveal);

    await waitFor(() => expect(screen.getByRole("button", { name: "deep.ts" })).toHaveFocus());
  });

  it("offers no reveal while no file is open", async () => {
    renderPanel({ openRequest: undefined });

    expect(await screen.findByRole("button", { name: "Reveal open file" })).toBeDisabled();
  });

  it("creates in the highlighted folder, not the root", async () => {
    createFileAt.mockResolvedValue(null);
    renderPanel({ openRequest: undefined });
    await userEvent.click(await screen.findByRole("button", { name: /src/ }));
    await userEvent.click(await screen.findByRole("button", { name: "New file in src" }));

    await userEvent.click(await screen.findByRole("textbox"));
    await userEvent.paste("helper.ts");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() =>
      expect(createFileAt).toHaveBeenCalledWith(CONNECTION, `${WORKSPACE}/src/helper.ts`),
    );
  });
});

describe("WorkspaceFilesPanel markdown preview", () => {
  async function enterMarkdownEdit() {
    renderPanel({ openRequest: request("README.md") });
    await waitFor(() => expect(screen.getByTestId("read-view")).toHaveTextContent("original"));
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await waitFor(() => expect(screen.getByTestId("editor")).toBeInTheDocument());
  }

  it("offers the three layouts for markdown", async () => {
    await enterMarkdownEdit();
    expect(screen.getByRole("button", { name: "Source only" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Source and preview" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Preview only" })).toBeInTheDocument();
  });

  it("offers no layout toggle for a file that is not markdown", async () => {
    renderPanel({ openRequest: request("src/main.ts") });
    await enterEditMode();

    expect(screen.queryByRole("button", { name: "Preview only" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Source and preview" })).toBeNull();
  });

  it("opens in source view when nothing has been chosen before", async () => {
    await enterMarkdownEdit();
    expect(screen.getByTestId("editor")).toBeInTheDocument();
    expect(screen.queryByTestId("read-view")).toBeNull();
  });

  /**
   * The point of the preview is to see the edit. Rendering what is on disk while the user is
   * typing something else would be worse than having no preview at all.
   */
  it("renders the draft, not the file on disk, and goes back to the source with it intact", async () => {
    await enterMarkdownEdit();
    typeDraft("# my heading");

    await userEvent.click(screen.getByRole("button", { name: "Preview only" }));

    await waitFor(() => expect(screen.getByTestId("read-view")).toHaveTextContent("my heading"));
    expect(screen.queryByTestId("editor")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Source only" }));

    await waitFor(() => expect(screen.getByTestId("editor")).toHaveValue("# my heading"));
  });

  it("shows editor and preview together in split", async () => {
    await enterMarkdownEdit();
    typeDraft("# my heading");

    await userEvent.click(screen.getByRole("button", { name: "Source and preview" }));

    await waitFor(() => expect(screen.getByTestId("read-view")).toHaveTextContent("my heading"));
    expect(screen.getByTestId("editor")).toBeInTheDocument();
  });

  it("can still save from the preview, and saves the draft", async () => {
    await enterMarkdownEdit();
    typeDraft("# my heading");
    await userEvent.click(screen.getByRole("button", { name: "Preview only" }));

    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(writeFile).toHaveBeenCalledWith(CONNECTION, `${WORKSPACE}/README.md`, "# my heading"),
    );
  });

  /**
   * happy-dom lays nothing out, so the edit area is driven directly here. The arithmetic behind
   * the threshold is covered by `resolveMarkdownLayout`; this checks the panel is wired to it.
   */
  it("collapses split to a single pane, sync toggle and all, when the panel is too narrow", async () => {
    getSettings.mockResolvedValue({ markdown_edit_layout: "split", updated_at: "now" });
    await enterMarkdownEdit();
    // A later edit opens in the stored layout rather than resetting to source.
    await waitFor(() => expect(screen.getByTestId("read-view")).toBeInTheDocument());
    await screen.findByRole("button", { name: "Turn off synced scrolling" });

    resizeEditArea(600);

    await waitFor(() => expect(screen.queryByTestId("read-view")).toBeNull());
    expect(screen.getByTestId("editor")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Source and preview" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /synced scrolling/ })).toBeNull();
  });

  it("brings split back when the panel is widened again", async () => {
    getSettings.mockResolvedValue({ markdown_edit_layout: "split", updated_at: "now" });
    await enterMarkdownEdit();
    resizeEditArea(600);
    await waitFor(() => expect(screen.queryByTestId("read-view")).toBeNull());

    resizeEditArea(1400);

    await waitFor(() => expect(screen.getByTestId("read-view")).toBeInTheDocument());
    expect(screen.getByTestId("editor")).toBeInTheDocument();
  });

  /**
   * The sync is the point of the split view, so a user who has never touched the toggle gets it
   * on — the stored value is `null` until they do.
   */
  it("has synced scrolling on by default, and persists the toggle so it survives a restart", async () => {
    getSettings.mockResolvedValue({ markdown_edit_layout: "split", updated_at: "now" });
    await enterMarkdownEdit();

    await userEvent.click(await screen.findByRole("button", { name: "Turn off synced scrolling" }));

    await waitFor(() =>
      expect(saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ markdown_scroll_sync: false }),
      ),
    );
    expect(
      await screen.findByRole("button", { name: "Turn on synced scrolling" }),
    ).toBeInTheDocument();
  });

  it("honours a stored off", async () => {
    getSettings.mockResolvedValue({
      markdown_edit_layout: "split",
      markdown_scroll_sync: false,
      updated_at: "now",
    });
    await enterMarkdownEdit();

    expect(
      await screen.findByRole("button", { name: "Turn on synced scrolling" }),
    ).toBeInTheDocument();
  });

  /**
   * With one pane there is nothing to keep in step, and a toggle that does nothing is worse than
   * no toggle at all.
   */
  it("offers no sync toggle outside the split view", async () => {
    await enterMarkdownEdit();

    expect(screen.queryByRole("button", { name: /synced scrolling/ })).toBeNull();
  });

  it("persists the chosen layout so it survives a restart", async () => {
    await enterMarkdownEdit();

    await userEvent.click(screen.getByRole("button", { name: "Source and preview" }));

    await waitFor(() =>
      expect(saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ markdown_edit_layout: "split" }),
      ),
    );
  });

  /**
   * The column is shared free text, so a value from a newer build — or a hand-edited row — must
   * not leave the pane blank.
   */
  it("falls back to source on an unrecognised stored layout", async () => {
    getSettings.mockResolvedValue({ markdown_edit_layout: "three-up", updated_at: "now" });
    await enterMarkdownEdit();

    expect(screen.getByTestId("editor")).toBeInTheDocument();
    expect(screen.queryByTestId("read-view")).toBeNull();
  });
});

describe("WorkspaceFilesPanel html preview", () => {
  async function enterHtmlEdit() {
    renderPanel({ openRequest: request("index.html") });
    await waitFor(() => expect(screen.getByTestId("read-view")).toHaveTextContent("original"));
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await waitFor(() => expect(screen.getByTestId("editor")).toBeInTheDocument());
  }

  /** The point of the feature: opening a page shows the page, not its source. */
  it("shows the rendered page rather than the source when not editing", async () => {
    renderPanel({ openRequest: request("index.html") });

    await waitFor(() => expect(screen.getByTestId("read-view")).toHaveTextContent("original"));
    expect(screen.queryByTestId("editor")).toBeNull();
  });

  it("offers the same three layouts markdown gets", async () => {
    await enterHtmlEdit();

    expect(screen.getByRole("button", { name: "Source only" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Source and preview" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Preview only" })).toBeInTheDocument();
  });

  /**
   * The preview is a cross-origin iframe, so the parent cannot read its scroll position — reading
   * it would need `allow-same-origin`, which is the one thing the sandbox is there for. A toggle
   * that cannot do anything is worse than no toggle.
   */
  it("offers no sync toggle in split, unlike markdown", async () => {
    getSettings.mockResolvedValue({ markdown_edit_layout: "split", updated_at: "now" });
    await enterHtmlEdit();
    await waitFor(() => expect(screen.getByTestId("read-view")).toBeInTheDocument());

    expect(screen.queryByRole("button", { name: /synced scrolling/ })).toBeNull();
  });
});

describe("WorkspaceFilesPanel conflict handling", () => {
  async function reachConflict() {
    renderPanel();
    await enterEditMode();
    typeDraft("mine");
    readFile.mockResolvedValue("the agent's version");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(screen.getByText(/changed while you were editing/i)).toBeInTheDocument(),
    );
  }

  it("overwrites with the draft when that is what the user picks", async () => {
    await reachConflict();
    await userEvent.click(screen.getByRole("button", { name: "Overwrite" }));

    await waitFor(() =>
      expect(writeFile).toHaveBeenCalledWith(CONNECTION, `${WORKSPACE}/src/main.ts`, "mine"),
    );
  });

  it("reloads the file from disk without writing when that is what the user picks", async () => {
    await reachConflict();
    const before = screen.getByTestId("editor").getAttribute("data-epoch");

    await userEvent.click(screen.getByRole("button", { name: /Reload, discarding mine/ }));

    await waitFor(() => expect(screen.getByTestId("editor")).toHaveValue("the agent's version"));
    // A new epoch is what tells the editor it may replace its buffer.
    expect(screen.getByTestId("editor").getAttribute("data-epoch")).not.toBe(before);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("leaves everything untouched on cancel", async () => {
    await reachConflict();
    // Unscoped: the header's exit reads "Discard" on a dirty buffer, so this Cancel is the
    // dialog's and nothing else's.
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByText(/changed while you were editing/i)).toBeNull());
    expect(screen.getByTestId("editor")).toHaveValue("mine");
    expect(writeFile).not.toHaveBeenCalled();
  });
});

describe("WorkspaceFilesPanel unsaved-work guards", () => {
  it("reports the open file so its tab can name it on hover", async () => {
    const onSelectedChange = vi.fn();
    renderPanel({ onSelectedChange });
    await waitFor(() => expect(onSelectedChange).toHaveBeenLastCalledWith("src/main.ts"));
  });

  it("reports its dirty state so the tab can refuse to close", async () => {
    const onDirtyChange = vi.fn();
    renderPanel({ onDirtyChange });
    await enterEditMode();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    typeDraft("edited");
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(true));
  });

  it("reports itself clean again once the draft is written", async () => {
    const onDirtyChange = vi.fn();
    renderPanel({ onDirtyChange });
    await enterEditMode();
    typeDraft("edited");
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(true));

    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
  });

  it("asks before leaving edit mode with unsaved changes", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("edited");

    await userEvent.click(screen.getByRole("button", { name: "Discard" }));

    expect(screen.getByText(/Discard unsaved changes/i)).toBeInTheDocument();
    expect(screen.getByTestId("editor")).toBeInTheDocument();
  });

  it("leaves edit mode without asking when nothing was changed", async () => {
    renderPanel();
    await enterEditMode();

    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(screen.queryByTestId("editor")).toBeNull());
    expect(screen.queryByText(/Discard unsaved changes/i)).toBeNull();
  });
});

describe("WorkspaceFilesPanel tabs", () => {
  beforeEach(() => {
    listContents.mockImplementation((_conn: unknown, path: string) =>
      Promise.resolve(
        path === WORKSPACE
          ? [
              { name: "src", is_dir: true },
              { name: "notes.md", is_dir: false },
            ]
          : [{ name: "main.ts", is_dir: false }],
      ),
    );
  });

  function tabNames() {
    return screen.getAllByRole("tab").map((t) => t.textContent);
  }

  it("is one tab stop, moved along the row by the arrow keys, Home and End", async () => {
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    const row = await screen.findByRole("tablist");
    const main = within(row).getByRole("tab", { name: /main\.ts/ });
    const notes = within(row).getByRole("tab", { name: /notes\.md/ });
    expect([main.tabIndex, notes.tabIndex]).toEqual([-1, 0]);

    fireEvent.keyDown(notes, { key: "ArrowLeft" });
    expect(main).toHaveAttribute("aria-selected", "true");
    expect(main).toHaveFocus();
    expect([main.tabIndex, notes.tabIndex]).toEqual([0, -1]);

    fireEvent.keyDown(main, { key: "End" });
    expect(notes).toHaveFocus();
    fireEvent.keyDown(notes, { key: "Home" });
    expect(main).toHaveFocus();
  });

  it("hands focus to the tab that takes over when the keyboard closes one", async () => {
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    const notes = await screen.findByRole("tab", { name: /notes\.md/ });
    act(() => notes.focus());

    fireEvent.keyDown(notes, { key: "Delete" });

    await waitFor(() => expect(screen.getByRole("tab", { name: /main\.ts/ })).toHaveFocus());
  });

  /** Tabs past the edge of the row are reached by scrolling it, as in the session's side panel. */
  it("scrolls the row of tabs sideways with the mouse wheel", async () => {
    renderPanel();
    const row = await screen.findByRole("tablist");
    Object.defineProperties(row, {
      scrollWidth: { configurable: true, value: 900 },
      clientWidth: { configurable: true, value: 300 },
    });

    // Measured from where it is, since happy-dom does not clamp the scroll that put the active tab
    // in view.
    const before = row.scrollLeft;
    fireEvent.wheel(row, { deltaY: 120 });

    expect(row.scrollLeft - before).toBe(120);
  });

  it("closes a tab from the keyboard with Delete", async () => {
    renderPanel();
    fireEvent.keyDown(await screen.findByRole("tab", { name: /main\.ts/ }), { key: "Delete" });
    await waitFor(() => expect(screen.queryByRole("tab")).toBeNull());
  });

  it("keeps unsaved tabs open on Close others, and says so", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("edited");
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    fireEvent.contextMenu(await screen.findByRole("tab", { name: /notes\.md/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Close others" }));

    expect(tabNames()).toEqual(["main.ts", "notes.md"]);
    expect(toast.info).toHaveBeenCalledWith("Kept main.ts open: it has unsaved changes.");
  });

  /** The point of keeping every pane in one list: a move is not a remount. */
  it("takes a draft along when its tab moves to the other side", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("edited");
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    fireEvent.contextMenu(await screen.findByRole("tab", { name: /main\.ts/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to the side" }));

    await waitFor(() => expect(document.querySelectorAll("[data-tab-row]")).toHaveLength(2));
    expect(screen.getByTestId("editor")).toHaveValue("edited");
  });

  it("opens a file to the side with Ctrl+Enter on its row in the tree", async () => {
    renderPanel();
    await screen.findByRole("tab", { name: /main\.ts/ });
    fireEvent.keyDown(await screen.findByRole("button", { name: /notes\.md/ }), {
      key: "Enter",
      ctrlKey: true,
    });

    await waitFor(() =>
      expect(
        [...document.querySelectorAll("[data-tab-row]")].map((r) =>
          [...r.querySelectorAll("[role=tab]")].map((t) => t.textContent),
        ),
      ).toEqual([["main.ts"], ["notes.md"]]),
    );
  });

  it("asks before Ctrl+W closes a tab with unsaved changes", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("edited");
    fireEvent.keyDown(screen.getByRole("tab", { name: /main\.ts/ }), { key: "w", ctrlKey: true });

    expect(await screen.findByText("Save changes to main.ts?")).toBeInTheDocument();
  });

  it("copies the absolute path from the tab's menu", async () => {
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    renderPanel();
    fireEvent.contextMenu(await screen.findByRole("tab", { name: /main\.ts/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Copy path" }));
    expect(writeText).toHaveBeenCalledWith("/work/repo/src/main.ts");
  });

  it("opens a file from the tree in a tab of its own, beside the one already open", async () => {
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    await waitFor(() => expect(tabNames()).toEqual(["main.ts", "notes.md"]));
    expect(screen.getByRole("tab", { name: /notes\.md/ })).toHaveAttribute("aria-selected", "true");
  });

  it("focuses a file that is already open rather than opening it twice", async () => {
    const { rerender } = renderPanel();
    await screen.findByRole("tab", { name: /main\.ts/ });
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    await screen.findByRole("tab", { name: /notes\.md/ });

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <WorkspaceFilesPanel
          workspacePath={WORKSPACE}
          connection={CONNECTION}
          openRequest={request("src/main.ts", { from: 2, to: 3 })}
        />
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByRole("tab", { name: /main\.ts/ })).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    expect(tabNames()).toEqual(["main.ts", "notes.md"]);
  });

  /** Each tab keeps its own pane mounted, so switching away and back loses nothing. */
  it("keeps a draft across a switch to another tab and back", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("edited");
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    await screen.findByRole("tab", { name: /notes\.md/ });

    await userEvent.click(screen.getByRole("tab", { name: /main\.ts/ }));

    expect(screen.getByTestId("editor")).toHaveValue("edited");
  });

  it("asks before closing a tab with unsaved changes, and saves when asked to", async () => {
    renderPanel();
    await enterEditMode();
    typeDraft("edited");

    await userEvent.click(
      await screen.findByRole("button", { name: "Close main.ts, which has unsaved changes" }),
    );
    expect(await screen.findByText("Save changes to main.ts?")).toBeInTheDocument();
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save" }),
    );

    await waitFor(() =>
      expect(writeFile).toHaveBeenCalledWith(CONNECTION, `${WORKSPACE}/src/main.ts`, "edited"),
    );
    await waitFor(() => expect(screen.queryByRole("tab")).toBeNull());
    expect(screen.getByText("No file open")).toBeInTheDocument();
  });

  /**
   * A save that is still writing cannot be called off: Cancel used to close the question while the
   * write went on, and the write then closed the tab over whatever had been typed since.
   */
  it("holds the close question open, with no way out, until Save has written", async () => {
    let finishWrite: () => void = () => {};
    writeFile.mockImplementation(
      () => new Promise<null>((resolve) => (finishWrite = () => resolve(null))),
    );
    renderPanel();
    await enterEditMode();
    typeDraft("edited");
    await userEvent.click(
      screen.getByRole("button", { name: "Close main.ts, which has unsaved changes" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(writeFile).toHaveBeenCalled());

    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Discard" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();

    act(() => finishWrite());
    await waitFor(() => expect(screen.queryByRole("tab")).toBeNull());
  });

  it("closes a clean tab without asking", async () => {
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: "Close main.ts" }));
    await waitFor(() => expect(screen.queryByRole("tab")).toBeNull());
  });

  /** The Agents view closes the whole session on Ctrl+W, from a listener on the window. */
  it("closes the file in front on Ctrl+W, and keeps the key from the session", async () => {
    const onWindow = vi.fn();
    window.addEventListener("keydown", onWindow);
    renderPanel();
    fireEvent.keyDown(await screen.findByRole("tab", { name: /main\.ts/ }), {
      key: "w",
      ctrlKey: true,
    });
    window.removeEventListener("keydown", onWindow);

    await waitFor(() => expect(screen.queryByRole("tab")).toBeNull());
    expect(onWindow).not.toHaveBeenCalled();
  });

  it("closes the tab Ctrl+W is pressed on, not the one in front", async () => {
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    await screen.findByRole("tab", { name: /notes\.md/ });

    fireEvent.keyDown(screen.getByRole("tab", { name: /main\.ts/ }), { key: "w", ctrlKey: true });

    await waitFor(() => expect(tabNames()).toEqual(["notes.md"]));
  });

  /** React hands a dialog's keys to the panel behind it, through the portal. */
  it("leaves the tabs alone on Ctrl+W typed in a dialog over the panel", async () => {
    renderPanel();
    fireEvent.contextMenu(await screen.findByRole("button", { name: /notes\.md/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));

    fireEvent.keyDown(await screen.findByRole("textbox"), { key: "w", ctrlKey: true });

    // The modal hides the panel from role queries, so the tab is looked up directly.
    expect(document.querySelector('[data-file-tab="src/main.ts"]')).not.toBeNull();
  });

  it("lets Ctrl+W through to the session when no file is open", async () => {
    const onWindow = vi.fn();
    window.addEventListener("keydown", onWindow);
    renderPanel({ openRequest: undefined });
    fireEvent.keyDown(await screen.findByRole("button", { name: /notes\.md/ }), {
      key: "w",
      ctrlKey: true,
    });
    window.removeEventListener("keydown", onWindow);

    expect(onWindow).toHaveBeenCalled();
  });

  /** The tree opens on the focused side, and the keyboard moves that focus as a click does. */
  it("opens from the tree on the side the keyboard last went into", async () => {
    listContents.mockResolvedValue([
      { name: "a.ts", is_dir: false },
      { name: "notes.md", is_dir: false },
    ]);
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    fireEvent.contextMenu(await screen.findByRole("tab", { name: /notes\.md/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to the side" }));
    await waitFor(() => expect(document.querySelectorAll("[data-tab-row]")).toHaveLength(2));

    act(() => screen.getByRole("tab", { name: /main\.ts/ }).focus());
    fireEvent.contextMenu(screen.getByRole("button", { name: /a\.ts/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Open" }));

    await waitFor(() =>
      expect(
        [...document.querySelectorAll("[data-tab-row]")].map((r) =>
          [...r.querySelectorAll("[role=tab]")].map((t) => t.textContent),
        ),
      ).toEqual([["main.ts", "a.ts"], ["notes.md"]]),
    );
  });

  it("moves a tab to a second side from its menu, and the split closes with it", async () => {
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    fireEvent.contextMenu(await screen.findByRole("tab", { name: /notes\.md/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to the side" }));

    await waitFor(() => expect(document.querySelectorAll("[data-tab-row]")).toHaveLength(2));

    await userEvent.click(screen.getByRole("button", { name: "Close notes.md" }));
    await waitFor(() => expect(document.querySelectorAll("[data-tab-row]")).toHaveLength(1));
  });

  it("resizes the two sides from the line between them, and evens them on double-click", async () => {
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    fireEvent.contextMenu(await screen.findByRole("tab", { name: /notes\.md/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to the side" }));
    const divider = await screen.findByRole("separator", { name: "Resize the sides" });

    fireEvent.keyDown(divider, { key: "ArrowRight" });
    expect(divider).toHaveAttribute("aria-valuenow", "55");

    fireEvent.doubleClick(divider);
    expect(divider).toHaveAttribute("aria-valuenow", "50");
  });

  it("flashes a link's lines once, not again when the file is closed and opened anew", async () => {
    renderPanel({ openRequest: request("src/main.ts", { from: 2, to: 3 }) });
    await waitFor(() =>
      expect(screen.getByTestId("read-view")).toHaveAttribute("data-reveal", "2-3"),
    );
    await userEvent.click(screen.getByRole("button", { name: "Close main.ts" }));
    await userEvent.click(await screen.findByRole("button", { name: /^src/ }));
    await userEvent.click(await screen.findByRole("button", { name: /main\.ts/ }));

    await screen.findByRole("tab", { name: /main\.ts/ });
    expect(screen.getByTestId("read-view")).not.toHaveAttribute("data-reveal");
  });

  it("does not count a discarded draft against the file once it is opened again", async () => {
    const onDirtyChange = vi.fn();
    renderPanel({ onDirtyChange });
    await enterEditMode();
    typeDraft("edited");
    await userEvent.click(
      screen.getByRole("button", { name: "Close main.ts, which has unsaved changes" }),
    );
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Discard" }),
    );
    await waitFor(() => expect(screen.queryByRole("tab")).toBeNull());
    onDirtyChange.mockClear();

    await userEvent.click(await screen.findByRole("button", { name: /^src/ }));
    await userEvent.click(await screen.findByRole("button", { name: /main\.ts/ }));

    expect(await screen.findByRole("button", { name: "Close main.ts" })).toBeInTheDocument();
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
  });

  /** Moving a node out and back in reloads an iframe preview and loses its scroll. */
  it("moves a tab across without moving its file in the page", async () => {
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    await screen.findByRole("tab", { name: /notes\.md/ });
    const removed: Node[] = [];
    const observer = new MutationObserver((records) =>
      records.forEach((r) => removed.push(...r.removedNodes)),
    );
    observer.observe(document.body, { childList: true, subtree: true });

    fireEvent.contextMenu(screen.getByRole("tab", { name: /main\.ts/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to the side" }));
    await waitFor(() => expect(document.querySelectorAll("[data-tab-row]")).toHaveLength(2));
    observer.disconnect();

    expect(removed.filter((n) => n instanceof Element && n.matches(".file-pane"))).toEqual([]);
  });

  /** A rename or delete would drop the pane, and the draft in it, without a word. */
  it.each(["Rename", "Delete"])(
    "refuses to %s a folder holding a file with unsaved changes",
    async (action) => {
      renderPanel();
      await enterEditMode();
      typeDraft("edited");
      fireEvent.contextMenu(await screen.findByRole("button", { name: /^src/ }));
      await userEvent.click(await screen.findByRole("menuitem", { name: action }));

      expect(toast.error).toHaveBeenCalledWith("Save or discard the changes to main.ts first.");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(screen.getByTestId("editor")).toHaveValue("edited");
    },
  );

  async function splitNotes() {
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    fireEvent.contextMenu(await screen.findByRole("tab", { name: /notes\.md/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to the side" }));
    return screen.findByRole("separator", { name: "Resize the sides" });
  }

  it("keeps each side at least 240px wide, even when the panel narrows after a drag", async () => {
    renderPanel();
    const divider = await splitNotes();
    resizeFilesGrid(1200);
    for (let i = 0; i < 12; i++) fireEvent.keyDown(divider, { key: "ArrowRight" });
    expect(divider).toHaveAttribute("aria-valuenow", "80");
    expect(divider).toHaveAttribute("aria-valuemax", "80");

    resizeFilesGrid(600);

    expect(divider).toHaveAttribute("aria-valuenow", "60");
    expect(divider).toHaveAttribute("aria-valuemin", "40");
    expect(divider).toHaveAttribute("aria-valuemax", "60");
  });

  it("opens a new split evenly, whatever the last one was dragged to", async () => {
    renderPanel();
    fireEvent.keyDown(await splitNotes(), { key: "ArrowRight" });
    await userEvent.click(screen.getByRole("button", { name: "Close notes.md" }));
    await waitFor(() =>
      expect(screen.queryByRole("separator", { name: "Resize the sides" })).toBeNull(),
    );

    expect(await splitNotes()).toHaveAttribute("aria-valuenow", "50");
  });

  it("selects no text while the line between the sides is dragged", async () => {
    renderPanel();
    expect(fireEvent.pointerDown(await splitNotes(), { pointerId: 1 })).toBe(false);
  });

  /** A maximized side panel restored to its column has no room for two sides. */
  it("joins the sides into one when the room for a split goes", async () => {
    const client = new QueryClient();
    const panel = (splitAllowed: boolean) => (
      <QueryClientProvider client={client}>
        <WorkspaceFilesPanel
          workspacePath={WORKSPACE}
          connection={CONNECTION}
          openRequest={FIRST}
          splitAllowed={splitAllowed}
        />
      </QueryClientProvider>
    );
    const FIRST = request("src/main.ts");
    const { rerender } = render(panel(true));
    await splitNotes();

    rerender(panel(false));

    await waitFor(() => expect(document.querySelectorAll("[data-tab-row]")).toHaveLength(1));
    expect(tabNames()).toEqual(["main.ts", "notes.md"]);
  });

  it("offers no split where the panel has no room for one", async () => {
    renderPanel({ splitAllowed: false });
    await userEvent.click(await screen.findByRole("button", { name: /notes\.md/ }));
    fireEvent.contextMenu(await screen.findByRole("tab", { name: /notes\.md/ }));

    expect(await screen.findByRole("menuitem", { name: "Move to the side" })).toHaveAttribute(
      "data-disabled",
    );
  });
});
