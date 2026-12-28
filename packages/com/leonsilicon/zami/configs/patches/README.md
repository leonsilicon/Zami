# @-/com.leonsilicon.zami.configs.patches

Zami's changes to code it doesn't own: upstream Zam (`repos/com/github/az4521/Zam`) and
npm packages. Each change is a [jssg](https://docs.codemod.com/jssg) codemod, the way
Haniverse patches its dependencies, so the change is made again on each new upstream
version instead of being a stored diff that stops applying.

```
codemods/<name>/codemod.ts    the file as upstream has it → the changed file (or null: no change)
codemods/<name>/patch.json    what it patches, and the files it must change ("bundles")
codemods/jssg.ts              editNodes(), editText(): exact edits, inside syntax nodes or anywhere
codemods/anchor.ts            where an edit's anchor is: exactly, or as upstream reflowed it
```

`patch.json` names one target:

```jsonc
// A source tree in the repository: applied to the copy the web app is built from
// (@-/com.leonsilicon.zami.web). The tree itself stays exactly as upstream has it.
{ "source": "repos/com/github/az4521/Zam", "bundles": ["src/lib/push.ts"] }

// An npm package: turned into a bun patch in patches/ and listed in the root
// package.json's patchedDependencies.
{
  "npmPackage": "react-native-webview",
  "versions": ["14.0.1"],
  "bundles": [{ "path": "apple/RNCWebViewImpl.m", "language": "cpp" }]
}
```

A bundle is a path (`.ts` or `.js`, which give its language) or `{ path, language }` with an
ast-grep language (`cpp` for Objective-C, which tree-sitter-cpp reads as one `ERROR` node).

```sh
vpx _patches check              # every codemod still applies (CI runs this)
vpx _patches generate [<name>]  # regenerate the npm codemods' bun patches
```

## Writing a codemod

`codemod.ts` default-exports `(root: SgRoot) => string | null`. Prefer `editNodes()` from
`codemods/jssg.ts`: each edit gives the exact text to replace and, optionally, the node kinds
to look in (the whole file otherwise) and text the node contains (the tightest such node is
used). `editText()` takes `[from, to]` pairs for the whole file. An npm codemod must be
idempotent (the package comes back from `bun patch` as last patched), so its edits also have
a `marker`, text only the changed file has, and are skipped when it's there. A codemod must
fail loudly when upstream drifts:

- a declared file that's gone, or that a codemod leaves unchanged, fails the build or the
  check, naming the codemod;
- an anchor that isn't found, or is found twice, throws;
- an edit inside a node an earlier edit changed is made in that node's new text; one whose
  node contains an earlier edit's throws (list it first).

An anchor that upstream only reindented or rewrapped (whitespace, and the trailing commas
Prettier adds or drops) still matches, once, and `_patches check` lists it under its codemod
as a `reflowed anchor`: it applied, but copy the anchor from the current upstream file. Any
other change to the anchored code fails as above.

Fix the codemod, never Zam's file. Codemods run in `codemod jssg run`'s sandbox: no runtime
imports from the workspace.
