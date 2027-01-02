import { describe, expect, it } from "vitest";
import { patchFiles } from "./patch";

const git = (text: string) => ({ format: "git_patch", text });

describe("patchFiles", () => {
  it("gives each change its own part of the patch", () => {
    const files = patchFiles(
      [
        { operation: "delete", path: "/p/old.ts" },
        { operation: "add", path: "/p/my file.ts" },
        { operation: "move", oldPath: "/p/a", path: "/p/b" },
        { operation: "modify", path: "/p/logo.png", fileType: "binary" },
        { operation: "modify", path: "/p/big.txt" },
      ],
      git(
        [
          "diff --git /p/my file.ts /p/my file.ts",
          "new file mode 100644",
          "--- /dev/null",
          "+++ /p/my file.ts\t",
          "@@ -0,0 +1 @@",
          "+one",
          "\\ No newline at end of file",
          "diff --git /p/old.ts /p/old.ts",
          "--- /p/old.ts",
          "+++ /dev/null",
          "@@ -1 +0,0 @@",
          "--- a comment",
          "diff --git /p/a /p/b",
          "similarity index 100%",
          "rename from /p/a",
          "rename to /p/b",
          "diff --git /p/logo.png /p/logo.png",
          "Binary files /p/logo.png and /p/logo.png differ",
          "",
        ].join("\n"),
      ),
    );
    expect(files).toEqual([
      { path: "/p/old.ts", note: "Deleted", lines: ["@@ -1 +0,0 @@", "--- a comment"] },
      {
        path: "/p/my file.ts",
        note: "New file",
        lines: ["@@ -0,0 +1 @@", "+one", "\\ No newline at end of file"],
      },
      { path: "/p/b", note: "Moved from /p/a", lines: [] },
      { path: "/p/logo.png", note: "Binary", lines: [] },
      { path: "/p/big.txt", note: "No text to show", lines: [] },
    ]);
  });

  it("does without a patch, or with one it cannot read", () => {
    const changes = [{ operation: "add", path: "/p/a" }];
    const bare = [{ path: "/p/a", note: "New file", lines: [] }];
    expect(patchFiles(changes, null)).toEqual(bare);
    expect(patchFiles(changes, { format: "_other", text: "x" })).toEqual(bare);
    expect(patchFiles(undefined, undefined)).toEqual([]);
  });
});
